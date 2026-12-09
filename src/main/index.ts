import { join } from 'node:path'
import { app, type BrowserWindow, dialog, nativeTheme, Notification, powerMonitor } from 'electron'
import appIcon from '../../resources/icon.png?asset'
import trayIcon from '../../resources/tray.png?asset'
import type { Page } from '@shared/types'
import { openDatabase, type OpenedDb } from './db'
import { registerIpc, send } from './ipc'
import { buildAppMenu } from './menu'
import { applyThemeSource } from './theme'
import { FocusTimer } from './timer'
import { AppTray } from './tray'
import { createMainWindow, syncTitleBarOverlay } from './window'

const isDev = !app.isPackaged
const isMac = process.platform === 'darwin'

// Tests (and power users) can point the app at a separate data folder.
const customUserData = process.env['PAPERBOARD_USER_DATA']
if (customUserData) app.setPath('userData', customUserData)

app.setAppUserModelId('com.paperboard.app')

let win: BrowserWindow | null = null
let opened: OpenedDb | null = null
let timer: FocusTimer | null = null
let tray: AppTray | null = null
let quitting = false
let trayHintShown = false

function showWindow(): void {
  if (!win || win.isDestroyed()) {
    if (opened) win = createWindow(opened)
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function navigate(page: Page): void {
  showWindow()
  send(win, 'app:navigate', page)
}

function notify(title: string, body: string, onClick?: () => void): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body, icon: appIcon, silent: false })
  if (onClick) n.on('click', onClick)
  n.show()
}

function createWindow(db: OpenedDb): BrowserWindow {
  const w = createMainWindow(db.repos, appIcon)

  w.on('enter-full-screen', () => send(w, 'window:fullscreen', true))
  w.on('leave-full-screen', () => send(w, 'window:fullscreen', false))

  w.on('close', (e) => {
    if (quitting) return
    const running = timer?.get().status === 'running'
    // macOS convention: closing hides. Elsewhere, keep running in the tray only while the timer runs.
    if (isMac || running) {
      e.preventDefault()
      w.hide()
      if (!isMac && !trayHintShown) {
        trayHintShown = true
        notify('Paperboard is still running', 'The focus timer keeps running in the tray.')
      }
    }
  })
  w.on('closed', () => {
    if (win === w) win = null
  })
  return w
}

function start(): void {
  const dbFile = join(app.getPath('userData'), 'paperboard.db')
  try {
    opened = openDatabase(dbFile)
  } catch (err) {
    dialog.showErrorBox(
      'Paperboard could not open its database',
      `${err instanceof Error ? err.message : String(err)}\n\nFile: ${dbFile}\n\nIf this mentions better-sqlite3 or NODE_MODULE_VERSION, run "npm run rebuild" (see README).`
    )
    app.exit(1)
    return
  }
  const db = opened
  const { repos } = db

  applyThemeSource(repos.settings.getAll().theme)
  timer = new FocusTimer(repos)
  const t = timer

  registerIpc({
    repos,
    timer: t,
    getWindow: () => win,
    userDataPath: app.getPath('userData'),
    onSettingsChanged: () => {
      applyThemeSource(repos.settings.getAll().theme)
      if (win) syncTitleBarOverlay(win)
      t.settingsChanged()
    },
    onRendererReady: () => {
      if (win && !win.isDestroyed() && !win.isVisible()) win.show()
    }
  })

  win = createWindow(db)

  tray = new AppTray({
    iconPath: trayIcon,
    showWindow,
    toggleTimer: () => t.toggle(),
    quit: () => {
      quitting = true
      app.quit()
    }
  })
  tray.update(t.get())

  t.on('state', (s) => {
    send(win, 'timer:state', s)
    tray?.update(s)
  })
  t.on('finished', (f) => {
    send(win, 'timer:finished', f)
    if (f.mode === 'focus') {
      notify('Paperboard', 'Focus session done. Time for a break.', () => navigate('focus'))
    } else {
      notify('Paperboard', 'Break is over. Ready to focus?', () => navigate('focus'))
    }
  })

  buildAppMenu(navigate, isDev)

  nativeTheme.on('updated', () => {
    if (win) syncTitleBarOverlay(win)
  })
  powerMonitor.on('resume', () => t.resync())
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  app.whenReady().then(start)

  app.on('activate', () => showWindow())

  app.on('before-quit', () => {
    quitting = true
  })

  app.on('window-all-closed', () => {
    if (!isMac) app.quit()
  })

  app.on('will-quit', () => {
    timer?.dispose()
    tray?.destroy()
    try {
      opened?.db.close()
    } catch {
      /* already closed */
    }
  })
}
