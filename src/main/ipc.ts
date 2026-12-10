import { open, readFile, stat, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { toISODate } from '@shared/date'
import { parseIcs, serializeIcs } from '@shared/ics'
import type {
  IcsImportResult,
  IpcChannel,
  IpcContract,
  IpcEventName,
  IpcEvents,
  PdfReadResult,
  UpdateStatus
} from '@shared/types'
import * as v from '@shared/validate'
import type { Repos } from './db'
import { ReadOnlyEventError } from './db/repos'
import { mt } from './i18n'
import type { CalendarSync } from './subscriptions'
import type { FolderSync } from './sync'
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
  folderSync: FolderSync
  quick: { close(): void }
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

/** Channels that change data which is backed up (and so synced). */
const DATA_CHANNEL =
  /^(tasks|events|notes|checkins|habits|journal|books|marks|expenses|countdowns):(?!list|get|days|checks|readPdf)|^settings:set$|^data:(import|reset)$|^subs:(add|remove)$/

let onDataWrite: (() => void) | null = null

function handle<K extends IpcChannel>(channel: K, fn: Handler<K>): void {
  ipcMain.handle(channel, async (e, ...args: unknown[]) => {
    if (!isTrustedSender(e)) throw new Error('Untrusted IPC sender')
    try {
      const result = await fn.call(e, ...args)
      if (DATA_CHANNEL.test(channel) && channel !== 'events:exportIcs') onDataWrite?.()
      return result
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

/** Largest PDF the reader opens (it is read into memory whole). */
const MAX_PDF_BYTES = 500 * 1024 * 1024

/** Asks for a PDF. Returns its path, or null if the dialog was closed. */
async function choosePdf(win: BrowserWindow | null): Promise<string | null> {
  const opts: Electron.OpenDialogOptions = {
    title: mt('dialog.pdfTitle'),
    properties: ['openFile'],
    filters: [{ name: mt('dialog.pdfFiles'), extensions: ['pdf'] }]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const file = res.canceled ? undefined : res.filePaths[0]
  if (!file) return null
  if (!(await isPdfFile(file))) throw new Error(mt('error.notPdf'))
  return file
}

/** True if the file starts like a PDF ("%PDF-" in its first kilobyte). */
async function isPdfFile(file: string): Promise<boolean> {
  const fh = await open(file, 'r')
  try {
    const buf = Buffer.alloc(1024)
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
    return buf.subarray(0, bytesRead).includes('%PDF-')
  } finally {
    await fh.close()
  }
}

/**
 * Reads a book's PDF for the reader. Only files that are PDFs are read, whatever path is stored
 * (a path can also arrive in a backup or a sync file).
 */
export async function readBookPdf(filePath: string | null): Promise<PdfReadResult> {
  if (!filePath) return { ok: false, reason: 'none', name: null }
  const name = basename(filePath)
  let size: number
  try {
    const st = await stat(filePath)
    if (!st.isFile()) return { ok: false, reason: 'missing', name }
    size = st.size
  } catch {
    return { ok: false, reason: 'missing', name }
  }
  if (size > MAX_PDF_BYTES) return { ok: false, reason: 'too-big', name }
  try {
    if (!/\.pdf$/i.test(filePath) || !(await isPdfFile(filePath))) return { ok: false, reason: 'unreadable', name }
    const buf = await readFile(filePath)
    return { ok: true, data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), name }
  } catch {
    return { ok: false, reason: 'unreadable', name }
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
  onDataWrite = () => deps.folderSync.changed()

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
    const removed = repos.tasks.remove(v.id(id))
    timer.taskRemoved(removed.map((t) => t.id))
    return changed(this, removed)
  })
  handle('tasks:restore', function (list) {
    return changed(this, repos.tasks.restore(v.array(list, v.task, 'tasks', 10_000)))
  })
  handle('tasks:clearCompleted', function () {
    const removed = repos.tasks.clearCompleted()
    timer.taskRemoved(removed.map((t) => t.id))
    return changed(this, removed)
  })
  handle('tasks:undoRepeat', function (list) {
    return changed(this, repos.tasks.undoRepeat(v.array(list, v.task, 'tasks', 1_000)))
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

  /* habits */
  handle('habits:list', () => repos.habits.list())
  handle('habits:create', function (title) {
    return changed(this, repos.habits.create(v.habitTitle(title)))
  })
  handle('habits:rename', function (id, title) {
    return changed(this, repos.habits.rename(v.id(id), v.habitTitle(title)))
  })
  handle('habits:remove', function (id) {
    return changed(this, repos.habits.remove(v.id(id)))
  })
  handle('habits:restore', function (bundle) {
    return changed(this, repos.habits.restore(v.habitBundle(bundle)))
  })
  handle('habits:checks', (since) => repos.habits.checks(v.isoDate(since, 'since')))
  handle('habits:set', function (id, date, done) {
    repos.habits.set(v.id(id), v.isoDate(date, 'date'), v.flag(done, 'done'))
    changed(this, null)
  })

  /* journal */
  handle('journal:get', (date) => repos.journal.get(v.isoDate(date, 'date')))
  handle('journal:days', () => repos.journal.days())
  handle('journal:save', function (date, patch) {
    return changed(this, repos.journal.save(v.isoDate(date, 'date'), v.journalUpdate(patch)))
  })

  /* reading list */
  handle('books:list', () => repos.books.list())
  handle('books:create', function (input) {
    return changed(this, repos.books.create(v.bookCreate(input)))
  })
  handle('books:update', function (id, patch) {
    return changed(this, repos.books.update(v.id(id), v.bookUpdate(patch)))
  })
  handle('books:remove', function (id) {
    return changed(this, repos.books.remove(v.id(id)))
  })
  handle('books:restore', function (list) {
    return changed(this, repos.books.restore(v.array(list, v.bookBundle, 'books', 10_000)))
  })
  handle('books:openPdf', async function (bookId) {
    const target = bookId === null ? null : v.id(bookId)
    if (target !== null && !repos.books.get(target)) throw new Error(`Book ${target} not found`)
    const file = await choosePdf(BrowserWindow.fromWebContents(this.sender))
    if (!file) return null
    const title =
      basename(file)
        .replace(/\.pdf$/i, '')
        .slice(0, 500) || basename(file)
    const book = target === null ? repos.books.createFromFile(title, file) : repos.books.setFile(target, file)
    return changed(this, book)
  })
  handle('books:readPdf', async (bookId) => {
    const book = repos.books.get(v.id(bookId))
    if (!book) throw new Error(`Book ${bookId} not found`)
    return readBookPdf(book.file_path)
  })
  handle('books:unlinkPdf', function (bookId) {
    return changed(this, repos.books.setFile(v.id(bookId), null))
  })

  /* highlights, drawings and notes in a book's PDF */
  handle('marks:list', (bookId) => repos.marks.list(v.id(bookId)))
  handle('marks:create', function (input) {
    return changed(this, repos.marks.create(v.markCreate(input)))
  })
  handle('marks:update', function (id, patch) {
    return changed(this, repos.marks.update(v.id(id), v.markUpdate(patch)))
  })
  handle('marks:remove', function (id) {
    return changed(this, repos.marks.remove(v.id(id)))
  })
  handle('marks:restore', function (list) {
    return changed(this, repos.marks.restore(v.array(list, v.mark, 'marks')))
  })

  /* expenses */
  handle('expenses:list', () => repos.expenses.list())
  handle('expenses:create', function (input) {
    return changed(this, repos.expenses.create(v.expenseCreate(input)))
  })
  handle('expenses:remove', function (id) {
    return changed(this, repos.expenses.remove(v.id(id)))
  })
  handle('expenses:restore', function (list) {
    return changed(this, repos.expenses.restore(v.array(list, v.expense, 'expenses', 10_000)))
  })

  /* countdowns */
  handle('countdowns:list', () => repos.countdowns.list())
  handle('countdowns:create', function (input) {
    return changed(this, repos.countdowns.create(v.countdownCreate(input)))
  })
  handle('countdowns:update', function (id, patch) {
    return changed(this, repos.countdowns.update(v.id(id), v.countdownUpdate(patch)))
  })
  handle('countdowns:remove', function (id) {
    return changed(this, repos.countdowns.remove(v.id(id)))
  })
  handle('countdowns:restore', function (list) {
    return changed(this, repos.countdowns.restore(v.array(list, v.countdown, 'countdowns', 10_000)))
  })

  /* sync folder */
  handle('sync:status', () => deps.folderSync.status())
  handle('sync:choose', async () => {
    const folder = await openDialog({
      title: mt('dialog.syncFolderTitle'),
      properties: ['openDirectory', 'createDirectory']
    })
    if (!folder) return deps.folderSync.status()
    return deps.folderSync.choose(folder)
  })
  handle('sync:now', () => deps.folderSync.syncNow())
  handle('sync:stop', () => deps.folderSync.stop())

  /* quick add */
  handle('quick:close', () => deps.quick.close())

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
  handle('timer:setTask', (taskId) => {
    if (taskId === null) return timer.setTask(null)
    const id = v.id(taskId)
    if (!repos.tasks.get(id)) throw new v.ValidationError(`Task ${id} not found`)
    return timer.setTask(id)
  })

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
