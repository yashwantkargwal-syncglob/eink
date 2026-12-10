import { join } from 'node:path'
import { app, type BrowserWindow, dialog, nativeTheme, Notification, powerMonitor } from 'electron'
import appIcon from '../../resources/icon.png?asset'
import trayIcon from '../../resources/tray.png?asset'
import type { Page } from '@shared/types'
import { openDatabase, type OpenedDb } from './db'
import { mainTranslator, mt, setMainLanguage } from './i18n'
import { broadcast, importIcsFile, registerIpc, send } from './ipc'
import { buildAppMenu } from './menu'
import { MiniWindow } from './mini'
import { QuickAdd } from './quick'
import { EventReminders, type ReminderNote } from './reminders'
import { CalendarSync, fetchCalendar } from './subscriptions'
import { FolderSync } from './sync'
import { applyThemeSource } from './theme'
import { FocusTimer } from './timer'
import { AppTray } from './tray'
import { Updater } from './updater'
import { createMainWindow, syncTitleBarOverlay } from './window'

const isDev = !app.isPackaged
const isMac = process.platform === 'darwin'

// Tests (and power users) can point the app at a separate data folder.
const customUserData = process.env['PAPERBOARD_USER_DATA']
if (customUserData) app.setPath('userData', customUserData)
// `npm run dev` gets its own data folder, so it can run next to the installed app (the
// single-instance lock is per data folder) and test data never mixes with real data.
else if (isDev) app.setPath('userData', join(app.getPath('appData'), 'Paperboard Dev'))

app.setAppUserModelId('com.paperboard.app')

let win: BrowserWindow | null = null
let opened: OpenedDb | null = null
let timer: FocusTimer | null = null
let tray: AppTray | null = null
let mini: MiniWindow | null = null
let updater: Updater | null = null
let calendarSync: CalendarSync | null = null
let reminders: EventReminders | null = null
let folderSync: FolderSync | null = null
let quick: QuickAdd | null = null
/** Notifications with buttons must stay referenced, or their events are lost to garbage collection. */
const liveNotifications = new Set<Notification>()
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

/** An event reminder, or a "Was it completed?" question with Done / Not done buttons. */
function showReminder(note: ReminderNote): void {
  if (!Notification.isSupported() || !opened) return
  const { repos } = opened
  if (note.kind === 'review') {
    notify(note.title, note.body, () => navigate('progress'))
    return
  }
  const ask = note.kind === 'checkin'
  const n = new Notification({
    title: note.title,
    body: note.body,
    icon: appIcon,
    // Linux shows no buttons; the question is also listed on the Progress page.
    actions: ask
      ? [
          { type: 'button', text: mt('notify.done') },
          { type: 'button', text: mt('notify.notDone') }
        ]
      : [],
    timeoutType: ask ? 'never' : 'default'
  })
  const forget = (): void => {
    liveNotifications.delete(n)
  }
  n.on('action', (details) => {
    forget()
    try {
      repos.checkins.set(note.eventId, note.date, details.actionIndex === 0 ? 'done' : 'missed')
      broadcast('data:changed', null)
      folderSync?.changed()
    } catch {
      /* the event was deleted meanwhile */
    }
  })
  n.on('click', () => {
    forget()
    navigate(ask ? 'progress' : 'calendar')
  })
  n.on('close', forget)
  liveNotifications.add(n)
  n.show()
}

/**
 * Something needs the app running after its window is closed: event notifications, the weekly
 * review or the quick-add shortcut (they all come from a running app).
 */
function notificationsOn(): boolean {
  if (!opened) return false
  const s = opened.repos.settings.getAll()
  return s.eventReminder !== 'off' || s.eventCheckin || s.weeklyReview || s.quickAdd
}

function createWindow(db: OpenedDb): BrowserWindow {
  const w = createMainWindow(db.repos, appIcon)

  w.on('enter-full-screen', () => send(w, 'window:fullscreen', true))
  w.on('leave-full-screen', () => send(w, 'window:fullscreen', false))

  w.on('close', (e) => {
    if (quitting) return
    const running = timer?.get().status === 'running'
    const reminding = notificationsOn()
    // macOS convention: closing hides. Elsewhere, keep running in the tray only while something needs
    // the app: a running focus timer, or event notifications (they can only come from a running app).
    if (isMac || running || reminding) {
      e.preventDefault()
      w.hide()
      if (!isMac && !trayHintShown) {
        trayHintShown = true
        notify(mt('notify.stillRunning'), mt(running ? 'notify.stillRunningBody' : 'notify.stillRunningReminders'))
      }
    }
  })
  w.on('closed', () => {
    if (win === w) win = null
    // The mini clock belongs to the main window; it closes with it unless the app keeps running.
    if (!quitting && !isMac && timer?.get().status !== 'running' && !notificationsOn()) mini?.close()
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

  const initial = repos.settings.getAll()
  applyThemeSource(initial.theme)
  setMainLanguage(initial.language)
  timer = new FocusTimer(repos)
  const t = timer

  const m = new MiniWindow({
    repos,
    iconPath: appIcon,
    onChange: (open) => {
      broadcast('mini:open', open)
      tray?.update()
    }
  })
  mini = m

  const u = new Updater((s) => broadcast('update:status', s))
  updater = u

  // Linked calendars: after each sync every window reloads its data.
  const cs = new CalendarSync(repos, fetchCalendar, () => broadcast('data:changed', null))
  calendarSync = cs

  // Sync folder: another computer's data replaces this one's, so everything reloads.
  const fs = new FolderSync({
    repos,
    onImported: () => {
      const s = repos.settings.getAll()
      applyThemeSource(s.theme)
      setMainLanguage(s.language)
      t.settingsChanged()
      q.setEnabled(s.quickAdd)
      broadcast('settings:changed', s)
      broadcast('data:changed', null)
      void cs.syncAll()
    },
    onStatus: (status) => broadcast('sync:status', status)
  })
  folderSync = fs

  const q = new QuickAdd({ repos, iconPath: appIcon })
  quick = q
  q.setEnabled(initial.quickAdd)

  const rebuildMenu = (): void =>
    buildAppMenu({
      navigate,
      toggleMini: () => m.toggle(),
      importIcs: () => {
        showWindow()
        importIcsFile(repos, win)
          .then((r) => {
            if (r.canceled) return
            broadcast('data:changed', null)
            navigate('calendar')
          })
          .catch((err: unknown) =>
            dialog.showErrorBox(mt('dialog.icsImportTitle'), String((err as Error).message ?? err))
          )
      },
      isDev
    })

  registerIpc({
    repos,
    timer: t,
    getWindow: () => win,
    userDataPath: app.getPath('userData'),
    mini: m,
    updates: u,
    sync: cs,
    folderSync: fs,
    quick: q,
    onSettingsChanged: () => {
      const s = repos.settings.getAll()
      q.setEnabled(s.quickAdd)
      applyThemeSource(s.theme)
      for (const w of [win, m.window()]) if (w) syncTitleBarOverlay(w)
      t.settingsChanged()
      u.setAuto(s.autoUpdate)
      if (setMainLanguage(s.language)) {
        rebuildMenu()
        tray?.update()
      }
    },
    onRendererReady: (w) => {
      if (w.isDestroyed() || w.isVisible()) return
      if (w === m.window()) w.showInactive()
      else w.show()
    }
  })

  win = createWindow(db)

  tray = new AppTray({
    iconPath: trayIcon,
    showWindow,
    toggleTimer: () => t.toggle(),
    toggleMini: () => m.toggle(),
    isMiniOpen: () => m.isOpen(),
    quickAdd: () => q.open(),
    hour12: () => repos.settings.getAll().hour12,
    quit: () => {
      quitting = true
      app.quit()
    }
  })
  tray.update(t.get())

  t.on('state', (s) => {
    broadcast('timer:state', s)
    tray?.update(s)
  })
  t.on('finished', (f) => {
    broadcast('timer:finished', f)
    fs.changed() // a focus session was saved
    notify('Paperboard', mt(f.mode === 'focus' ? 'notify.focusDone' : 'notify.breakDone'), () => navigate('focus'))
  })

  rebuildMenu()
  u.setAuto(initial.autoUpdate)

  nativeTheme.on('updated', () => {
    for (const w of [win, m.window()]) if (w) syncTitleBarOverlay(w)
  })
  cs.start()
  const r = new EventReminders(repos, mainTranslator, showReminder)
  reminders = r
  r.start()
  fs.start()
  powerMonitor.on('resume', () => {
    t.resync()
    void cs.syncAll()
    void fs.syncNow()
    r.tick()
  })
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
    folderSync?.flushOnQuit()
    folderSync?.dispose()
    quick?.dispose()
    updater?.dispose()
    calendarSync?.dispose()
    reminders?.dispose()
    timer?.dispose()
    tray?.destroy()
    try {
      opened?.db.close()
    } catch {
      /* already closed */
    }
  })
}
