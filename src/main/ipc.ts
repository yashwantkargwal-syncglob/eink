import { readFile, writeFile } from 'node:fs/promises'
import { app, type BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { toISODate } from '@shared/date'
import type { IpcChannel, IpcContract, IpcEventName, IpcEvents } from '@shared/types'
import * as v from '@shared/validate'
import type { Repos } from './db'
import type { FocusTimer } from './timer'

type Handler<K extends IpcChannel> = (
  ...args: unknown[]
) => IpcContract[K]['result'] | Promise<IpcContract[K]['result']>

export interface IpcDeps {
  repos: Repos
  timer: FocusTimer
  getWindow: () => BrowserWindow | null
  onSettingsChanged: () => void
  onRendererReady: () => void
  userDataPath: string
}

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
    return fn(...args)
  })
}

export function send<E extends IpcEventName>(win: BrowserWindow | null, event: E, payload: IpcEvents[E]): void {
  if (win && !win.isDestroyed()) win.webContents.send(event, payload)
}

export function registerIpc(deps: IpcDeps): void {
  const { repos, timer, getWindow } = deps

  /* tasks */
  handle('tasks:list', () => repos.tasks.list())
  handle('tasks:create', (input) => repos.tasks.create(v.taskCreate(input)))
  handle('tasks:update', (id, patch) => repos.tasks.update(v.id(id), v.taskUpdate(patch)))
  handle('tasks:remove', (id) => repos.tasks.remove(v.id(id)))
  handle('tasks:restore', (list) => repos.tasks.restore(v.array(list, v.task, 'tasks', 10_000)))
  handle('tasks:clearCompleted', () => repos.tasks.clearCompleted())

  /* events */
  handle('events:list', () => repos.events.list())
  handle('events:create', (input) => repos.events.create(v.eventCreate(input)))
  handle('events:update', (id, patch) => repos.events.update(v.id(id), v.eventUpdate(patch)))
  handle('events:remove', (id) => repos.events.remove(v.id(id)))
  handle('events:restore', (list) => repos.events.restore(v.array(list, v.event, 'events', 10_000)))

  /* notes */
  handle('notes:list', () => repos.notes.list())
  handle('notes:create', (input) => repos.notes.create(v.noteCreate(input)))
  handle('notes:update', (id, patch) => repos.notes.update(v.id(id), v.noteUpdate(patch)))
  handle('notes:remove', (id) => repos.notes.remove(v.id(id)))
  handle('notes:restore', (list) => repos.notes.restore(v.array(list, v.note, 'notes', 10_000)))

  /* focus */
  handle('focus:list', (since) => repos.focus.list(v.sinceIso(since)))

  /* settings */
  handle('settings:get', () => repos.settings.getAll())
  handle('settings:set', (patch) => {
    const result = repos.settings.set(v.settingsPatch(patch))
    deps.onSettingsChanged()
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
    const win = getWindow()
    const opts: Electron.SaveDialogOptions = {
      title: 'Export Paperboard data',
      defaultPath: `paperboard-backup-${toISODate(new Date())}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return { canceled: true }
    await writeFile(res.filePath, JSON.stringify(repos.data.exportAll(), null, 2), 'utf8')
    return { canceled: false, path: res.filePath }
  })

  handle('data:import', async () => {
    const win = getWindow()
    const opts: Electron.OpenDialogOptions = {
      title: 'Import Paperboard backup',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const file = res.filePaths[0]
    if (res.canceled || !file) return { canceled: true }

    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      throw new Error('The file is not valid JSON.')
    }
    const backup = v.backup(parsed)

    const confirmOpts: Electron.MessageBoxOptions = {
      type: 'warning',
      buttons: ['Replace all data', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Import backup',
      message: 'Replace all current data with this backup?',
      detail: `The backup contains ${backup.tasks.length} tasks, ${backup.events.length} events and ${backup.notes.length} notes. Your current tasks, events, notes and settings will be replaced. This cannot be undone.`
    }
    const confirm = win ? await dialog.showMessageBox(win, confirmOpts) : await dialog.showMessageBox(confirmOpts)
    if (confirm.response !== 0) return { canceled: true }

    const counts = repos.data.importAll(backup)
    timer.reset()
    deps.onSettingsChanged()
    return { canceled: false, counts }
  })

  handle('data:reset', () => {
    timer.reset()
    repos.data.clear(false)
    timer.settingsChanged()
    deps.onSettingsChanged()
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

  /* app */
  handle('app:ready', () => deps.onRendererReady())
  handle('app:info', () => ({
    version: app.getVersion(),
    dataPath: deps.userDataPath,
    platform: process.platform
  }))
}
