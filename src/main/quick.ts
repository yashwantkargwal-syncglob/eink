import { join } from 'node:path'
import { BrowserWindow, globalShortcut, screen } from 'electron'
import type { Repos } from './db'
import { mt } from './i18n'
import { PALETTE, resolveTheme } from './theme'

export const QUICK_ADD_SHORTCUT = 'CommandOrControl+Shift+Space'
const W = 560
const H = 76

/**
 * A small "add a task" box that opens with Ctrl+Shift+Space from any app, while Paperboard runs
 * (also from the tray). Enter adds the task, Esc or clicking elsewhere closes it.
 */
export class QuickAdd {
  private win: BrowserWindow | null = null
  private registered = false

  constructor(private readonly deps: { repos: Repos; iconPath: string }) {}

  /** Registers or removes the global shortcut. Returns false if another app already uses it. */
  setEnabled(on: boolean): boolean {
    if (on && !this.registered) {
      try {
        this.registered = globalShortcut.register(QUICK_ADD_SHORTCUT, () => this.open())
      } catch {
        this.registered = false
      }
      return this.registered
    }
    if (!on && this.registered) {
      globalShortcut.unregister(QUICK_ADD_SHORTCUT)
      this.registered = false
    }
    return true
  }

  isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed()
  }

  close(): void {
    if (this.isOpen()) this.win!.close()
  }

  open(): void {
    if (this.isOpen()) {
      this.win!.show()
      this.win!.focus()
      return
    }
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const dark = resolveTheme(this.deps.repos.settings.getAll().theme) === 'night'
    const w = new BrowserWindow({
      x: Math.round(area.x + (area.width - W) / 2),
      y: Math.round(area.y + area.height * 0.22),
      width: W,
      height: H,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      title: mt('quick.title'),
      icon: this.deps.iconPath,
      backgroundColor: dark ? PALETTE.night.paper : PALETTE.paper.paper,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    })
    w.setAlwaysOnTop(true, 'pop-up-menu')
    this.win = w
    w.on('blur', () => {
      if (!w.isDestroyed()) w.close()
    })
    w.on('closed', () => {
      if (this.win === w) this.win = null
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())

    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl) void w.loadURL(`${devUrl}#quick`)
    else void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'quick' })
  }

  dispose(): void {
    if (this.registered) globalShortcut.unregister(QUICK_ADD_SHORTCUT)
    this.registered = false
    this.close()
  }
}
