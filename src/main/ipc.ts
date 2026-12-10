import { readFile, stat, writeFile } from 'node:fs/promises'
import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { toISODate } from '@shared/date'
import { parseIcs, serializeIcs } from '@shared/ics'
import type { IcsImportResult, IpcChannel, IpcContract, IpcEventName, IpcEvents, UpdateStatus } from '@shared/types'
import * as v from '@shared/validate'
import type { Repos } from './db'
import { ReadOnlyEventError } from './db/repos'
import { mt } from './i18n'
import type { CalendarSync } from './subscriptions'
import type { FocusTimer } from './timer'

type Handler<K extends IpcChannel> = (
  this: IpcMainInvokeEvent,
  ...args: unknown[]
) => IpcContract[K]['result'] | Promise<IpcContract[K]['result']>

export interface IpcDeps {
  repos: Repos
  timer: FocusTimer
  getWindow: () => BrowserWindow | null
  onSettingsChanged: () => void
  onRendererReady: (win: BrowserWindow) => void
  mini: { toggle(): boolean; isOpen(): boolean; close(): void }
  updates: { get(): UpdateStatus; check(): Promise<UpdateStatus>; install(): void }
  sync: CalendarSync
  userDataPath: string
}

const MAX_ICS_BYTES = 20 * 1024 * 1024

/** Only accept IPC from our own renderer (dev server or the packaged file). */
function isTrustedSender(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? ''
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev && url.startsWith(dev)) return true
  return url.startsWith('file://')
}

function handle<K extends IpcChannel>(channel: K, fn: Handler<K>): void {
  ipcMain.handle(channel, async (e, ...args: unknown[]) => {
    if (!isTrustedSender(e)) throw new Error('Untrusted IPC sender')
    try {
      return await fn.call(e, ...args)
    } catch (err) {
      if (err instanceof ReadOnlyEventError) throw new Error(mt('error.subReadOnly'), { cause: err })
      throw err
    }
  })
}

export function send<E extends IpcEventName>(win: BrowserWindow | null, event: E, payload: IpcEvents[E]): void {
  if (win && !win.isDestroyed()) win.webContents.send(event, payload)
}

/** Sends an event to every open window (main window and mini clock), except `except`. */
export function broadcast<E extends IpcEventName>(event: E, payload: IpcEvents[E], except?: WebContents): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || w.webContents === except) continue
    w.webContents.send(event, payload)
  }
}

/** Asks for an .ics file and adds its events. Used by the Calendar page, Settings and the File menu. */
export async function importIcsFile(repos: Repos, win: BrowserWindow | null): Promise<IcsImportResult> {
  const opts: Electron.OpenDialogOptions = {
    title: mt('dialog.icsImportTitle'),
    properties: ['openFile'],
    filters: [{ name: mt('dialog.calendarFiles'), extensions: ['ics', 'ical', 'icalendar'] }]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const file = res.canceled ? undefined : res.filePaths[0]
  if (!file) return { canceled: true, added: 0, updated: 0, skipped: 0 }
  if ((await stat(file)).size > MAX_ICS_BYTES) throw new Error(mt('error.notIcs'))
  let parsed: ReturnType<typeof parseIcs>
  try {
    parsed = parseIcs(await readFile(file, 'utf8'))
  } catch {
    throw new Error(mt('error.notIcs'))
  }
  const { added, updated } = repos.events.importMany(parsed.events)
  return { canceled: false, added, updated, skipped: parsed.skipped }
}

export function registerIpc(deps: IpcDeps): void {
  const { repos, timer, getWindow } = deps

  /** Runs a data change and tells the other windows to reload. */
  function changed<T>(e: IpcMainInvokeEvent, result: T): T {
    broadcast('data:changed', null, e.sender)
    return result
  }

  async function saveDialog(opts: Electron.SaveDialogOptions): Promise<string | null> {
    const win = getWindow()
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    return res.canceled || !res.filePath ? null : res.filePath
  }

  async function openDialog(opts: Electron.OpenDialogOptions): Promise<string | null> {
    const win = getWindow()
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : (res.filePaths[0] ?? null)
  }

  /* tasks */
  handle('tasks:list', () => repos.tasks.list())
  handle('tasks:create', function (input) {
    return changed(this, repos.tasks.create(v.taskCreate(input)))
  })
  handle('tasks:update', function (id, patch) {
    return changed(this, repos.tasks.update(v.id(id), v.taskUpdate(patch)))
  })
  handle('tasks:remove', function (id) {
    return changed(this, repos.tasks.remove(v.id(id)))
  })
  handle('tasks:restore', function (list) {
    return changed(this, repos.tasks.restore(v.array(list, v.task, 'tasks', 10_000)))
  })
  handle('tasks:clearCompleted', function () {
    return changed(this, repos.tasks.clearCompleted())
  })

  /* events */
  handle('events:list', () => repos.events.list())
  handle('events:create', function (input) {
    return changed(this, repos.events.create(v.eventCreate(input)))
  })
  handle('events:update', function (id, patch) {
    return changed(this, repos.events.update(v.id(id), v.eventUpdate(patch)))
  })
  handle('events:updateOccurrence', function (id, date, scope, patch) {
    const result = repos.events.updateOccurrence(
      v.id(id),
      v.isoDate(date, 'date'),
      v.editScope(scope),
      v.eventUpdate(patch)
    )
    return changed(this, result)
  })
  handle('events:remove', function (id) {
    return changed(this, repos.events.remove(v.id(id)))
  })
  handle('events:removeOccurrence', function (id, date, scope) {
    return changed(this, repos.events.removeOccurrence(v.id(id), v.isoDate(date, 'date'), v.editScope(scope)))
  })
  handle('events:restore', function (list) {
    return changed(this, repos.events.restore(v.array(list, v.event, 'events', 10_000)))
  })

  handle('events:importIcs', async function () {
    const result = await importIcsFile(repos, getWindow())
    if (!result.canceled) broadcast('data:changed', null, this.sender)
    return result
  })

  handle('events:exportIcs', async () => {
    const file = await saveDialog({
      title: mt('dialog.icsExportTitle'),
      defaultPath: `paperboard-calendar-${toISODate(new Date())}.ics`,
      filters: [{ name: mt('dialog.calendarFiles'), extensions: ['ics'] }]
    })
    if (!file) return { canceled: true }
    await writeFile(file, serializeIcs(repos.events.ownList()), 'utf8')
    return { canceled: false, path: file }
  })

  /* linked calendars (one-way sync, e.g. Google Calendar's secret iCal address) */
  handle('subs:list', () => repos.subscriptions.list())
  handle('subs:add', async (input) => {
    let valid: ReturnType<typeof v.subscriptionCreate>
    try {
      valid = v.subscriptionCreate(input)
    } catch {
      throw new Error(mt('error.subUrl'))
    }
    return deps.sync.add(valid)
  })
  handle('subs:remove', function (id) {
    repos.subscriptions.remove(v.id(id))
    broadcast('data:changed', null, this.sender)
  })
  handle('subs:sync', async (id) => {
    if (id === null) return deps.sync.syncAll()
    await deps.sync.syncOne(v.id(id))
    return repos.subscriptions.list()
  })

  /* notes */
  handle('notes:list', () => repos.notes.list())
  handle('notes:create', (input) => repos.notes.create(v.noteCreate(input)))
  handle('notes:update', (id, patch) => repos.notes.update(v.id(id), v.noteUpdate(patch)))
  handle('notes:remove', (id) => repos.notes.remove(v.id(id)))
  handle('notes:restore', (list) => repos.notes.restore(v.array(list, v.note, 'notes', 10_000)))

  /* focus */
  handle('focus:list', (since) => repos.focus.list(v.sinceIso(since)))

  handle('checkins:list', (since) => repos.checkins.list(v.isoDate(since, 'since')))
  handle('checkins:set', function (eventId, date, status) {
    return changed(this, repos.checkins.set(v.id(eventId), v.isoDate(date, 'date'), v.checkinStatus(status)))
  })
  handle('progress:get', (from, to) => {
    const a = v.isoDate(from, 'from')
    const b = v.isoDate(to, 'to')
    if (b < a) throw new v.ValidationError('"to" must not be before "from"')
    return repos.progress.get(a, b)
  })

  /* settings */
  handle('settings:get', () => repos.settings.getAll())
  handle('settings:set', function (patch) {
    const result = repos.settings.set(v.settingsPatch(patch))
    deps.onSettingsChanged()
    broadcast('settings:changed', result, this.sender)
    return result
  })

  /* timer */
  handle('timer:get', () => timer.get())
  handle('timer:toggle', () => timer.toggle())
  handle('timer:reset', () => timer.reset())
  handle('timer:skip', () => timer.skip())
  handle('timer:setMode', (mode) => timer.setMode(v.focusMode(mode)))

  /* data */
  handle('data:export', async () => {
    const file = await saveDialog({
      title: mt('dialog.exportTitle'),
      defaultPath: `paperboard-backup-${toISODate(new Date())}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (!file) return { canceled: true }
    await writeFile(file, JSON.stringify(repos.data.exportAll(), null, 2), 'utf8')
    return { canceled: false, path: file }
  })

  handle('data:import', async function () {
    const file = await openDialog({
      title: mt('dialog.importTitle'),
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (!file) return { canceled: true }

    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      throw new Error(mt('error.notJson'))
    }
    const backup = v.backup(parsed)

    const win = getWindow()
    const confirmOpts: Electron.MessageBoxOptions = {
      type: 'warning',
      buttons: [mt('dialog.replaceBtn'), mt('common.cancel')],
      defaultId: 1,
      cancelId: 1,
      title: mt('dialog.replaceTitle'),
      message: mt('dialog.replaceMsg'),
      detail: mt('dialog.replaceDetail', {
        tasks: backup.tasks.length,
        events: backup.events.length,
        notes: backup.notes.length
      })
    }
    const confirm = win ? await dialog.showMessageBox(win, confirmOpts) : await dialog.showMessageBox(confirmOpts)
    if (confirm.response !== 0) return { canceled: true }

    const counts = repos.data.importAll(backup)
    void deps.sync.syncAll() // download the linked calendars from the backup again
    timer.reset()
    deps.onSettingsChanged()
    broadcast('settings:changed', repos.settings.getAll(), this.sender)
    broadcast('data:changed', null, this.sender)
    return { canceled: false, counts }
  })

  handle('data:reset', function () {
    timer.reset()
    repos.data.clear(false)
    timer.settingsChanged()
    deps.onSettingsChanged()
    broadcast('settings:changed', repos.settings.getAll(), this.sender)
    broadcast('data:changed', null, this.sender)
  })

  handle('data:openFolder', async () => {
    const err = await shell.openPath(deps.userDataPath)
    if (err) throw new Error(err)
  })

  /* window */
  handle('window:setFullScreen', (on) => {
    if (typeof on !== 'boolean') throw new Error('fullscreen must be a boolean')
    const win = getWindow()
    if (!win) return false
    win.setFullScreen(on)
    return on
  })
  handle('window:isFullScreen', () => getWindow()?.isFullScreen() ?? false)

  /* mini clock */
  handle('mini:toggle', () => deps.mini.toggle())
  handle('mini:isOpen', () => deps.mini.isOpen())
  handle('mini:close', () => deps.mini.close())

  /* updates */
  handle('update:status', () => deps.updates.get())
  handle('update:check', () => deps.updates.check())
  handle('update:install', () => deps.updates.install())

  /* app */
  handle('app:ready', function () {
    const win = BrowserWindow.fromWebContents(this.sender)
    if (win) deps.onRendererReady(win)
  })
  handle('app:info', () => ({
    version: app.getVersion(),
    dataPath: deps.userDataPath,
    platform: process.platform
  }))
}
