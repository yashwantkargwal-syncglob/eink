import { join } from 'node:path'
import { BrowserWindow, nativeTheme, screen, shell, type Rectangle } from 'electron'
import type { Repos } from './db'
import { PALETTE, resolveTheme } from './theme'

const STATE_KEY = '__window'
export const TITLE_BAR_HEIGHT = 36
const MIN_W = 900
const MIN_H = 640

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

function loadState(repos: Repos): WindowState {
  const saved = repos.settings.getRaw<WindowState>(STATE_KEY)
  const fallback: WindowState = { width: 1180, height: 780, maximized: false }
  if (!saved || typeof saved.width !== 'number' || typeof saved.height !== 'number') return fallback
  const state: WindowState = {
    ...saved,
    width: Math.max(MIN_W, saved.width),
    height: Math.max(MIN_H, saved.height),
    maximized: saved.maximized === true
  }
  // Only restore the position if the window would be visible on a connected display.
  if (typeof state.x === 'number' && typeof state.y === 'number') {
    const rect: Rectangle = { x: state.x, y: state.y, width: state.width, height: state.height }
    const visible = screen.getAllDisplays().some((d) => intersects(rect, d.workArea))
    if (!visible) {
      delete state.x
      delete state.y
    }
  }
  return state
}

function intersects(a: Rectangle, b: Rectangle): boolean {
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return overlapX > 100 && overlapY > 50
}

export function titleBarOverlayFor(dark: boolean): Electron.TitleBarOverlayOptions {
  const p = dark ? PALETTE.night : PALETTE.paper
  return { color: p.paper, symbolColor: p.ink, height: TITLE_BAR_HEIGHT }
}

export function createMainWindow(repos: Repos, iconPath: string): BrowserWindow {
  const state = loadState(repos)
  const dark = resolveTheme(repos.settings.getAll().theme) === 'night'
  const isMac = process.platform === 'darwin'

  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: MIN_W,
    minHeight: MIN_H,
    show: false,
    title: 'Paperboard',
    icon: iconPath,
    backgroundColor: dark ? PALETTE.night.paper : PALETTE.paper.paper,
    // One continuous e-paper surface: hide the native title bar, keep native window controls.
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 14, y: 11 } } : { titleBarOverlay: titleBarOverlayFor(dark) }),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true
    }
  })

  if (state.maximized) win.maximize()

  // Show once the renderer has applied the theme (app:ready), with a fallback.
  const fallback = setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show()
  }, 4000)
  win.once('show', () => clearTimeout(fallback))

  // Persist size and position.
  let saveTimer: NodeJS.Timeout | null = null
  const save = (): void => {
    if (win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return
    const maximized = win.isMaximized()
    const b = win.getNormalBounds()
    repos.settings.setRaw(STATE_KEY, {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      maximized
    } satisfies WindowState)
  }
  const saveSoon = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(save, 400)
  }
  win.on('resize', saveSoon)
  win.on('move', saveSoon)
  win.on('maximize', saveSoon)
  win.on('unmaximize', saveSoon)
  win.on('close', save)

  // Never open new windows inside the app; send links to the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))

  return win
}

/** Keeps the Windows/Linux caption buttons in the current paper colour. */
export function syncTitleBarOverlay(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? PALETTE.night.paper : PALETTE.paper.paper)
  if (process.platform === 'darwin') return
  try {
    win.setTitleBarOverlay(titleBarOverlayFor(nativeTheme.shouldUseDarkColors))
  } catch {
    /* overlay not supported on this platform/window manager */
  }
}
