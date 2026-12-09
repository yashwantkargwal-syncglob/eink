import { join } from 'node:path'
import { BrowserWindow, screen, type Rectangle } from 'electron'
import type { Repos } from './db'
import { mt } from './i18n'
import { PALETTE, resolveTheme } from './theme'

const STATE_KEY = '__mini'
export const MINI_W = 280
export const MINI_H = 168

interface MiniState {
  x: number
  y: number
}

/** A small, frameless, always-on-top window with the clock, the focus timer and the next event. */
export class MiniWindow {
  private win: BrowserWindow | null = null

  constructor(private readonly deps: { repos: Repos; iconPath: string; onChange: (open: boolean) => void }) {}

  isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed()
  }

  window(): BrowserWindow | null {
    return this.isOpen() ? this.win : null
  }

  toggle(): boolean {
    if (this.isOpen()) this.close()
    else this.open()
    return this.isOpen()
  }

  close(): void {
    if (this.isOpen()) this.win!.close()
  }

  open(): void {
    if (this.isOpen()) {
      this.win!.show()
      return
    }
    const { repos } = this.deps
    const pos = this.position()
    const dark = resolveTheme(repos.settings.getAll().theme) === 'night'
    const w = new BrowserWindow({
      ...pos,
      width: MINI_W,
      height: MINI_H,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      title: mt('mini.label'),
      icon: this.deps.iconPath,
      backgroundColor: dark ? PALETTE.night.paper : PALETTE.paper.paper,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false
      }
    })
    w.setAlwaysOnTop(true, 'floating')
    this.win = w

    const fallback = setTimeout(() => {
      if (!w.isDestroyed() && !w.isVisible()) w.showInactive()
    }, 3000)
    w.once('show', () => clearTimeout(fallback))

    w.on('moved', () => {
      if (w.isDestroyed()) return
      const [x, y] = w.getPosition()
      repos.settings.setRaw(STATE_KEY, { x, y } satisfies MiniState)
    })
    w.on('closed', () => {
      if (this.win === w) this.win = null
      this.deps.onChange(false)
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())

    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl) void w.loadURL(`${devUrl}#mini`)
    else void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'mini' })

    this.deps.onChange(true)
  }

  /** Saved position if it is still on a screen, otherwise the top-right corner of the main screen. */
  private position(): MiniState {
    const saved = this.deps.repos.settings.getRaw<MiniState>(STATE_KEY)
    if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
      const rect: Rectangle = { x: saved.x, y: saved.y, width: MINI_W, height: MINI_H }
      const onScreen = screen.getAllDisplays().some((d) => {
        const a = d.workArea
        return rect.x >= a.x - 40 && rect.y >= a.y - 10 && rect.x + 60 <= a.x + a.width && rect.y + 40 <= a.y + a.height
      })
      if (onScreen) return saved
    }
    const area = screen.getPrimaryDisplay().workArea
    return { x: area.x + area.width - MINI_W - 24, y: area.y + 24 }
  }
}
