import { Menu, nativeImage, Tray } from 'electron'
import { formatCountdown } from '@shared/date'
import { createFormatter } from '@shared/i18n'
import type { TimerState } from '@shared/types'
import { mainTranslator, mt } from './i18n'

export interface TrayDeps {
  iconPath: string
  showWindow: () => void
  toggleTimer: () => void
  toggleMini: () => void
  isMiniOpen: () => boolean
  /** Opens the quick "add a task" box. */
  quickAdd: () => void
  /** The 12/24-hour clock setting. */
  hour12: () => boolean
  quit: () => void
}

const MODE_KEY = { focus: 'focus.focus', short: 'focus.short', long: 'focus.long' } as const

export class AppTray {
  private tray: Tray
  private lastKey = ''
  private lastState: TimerState | null = null

  constructor(private readonly deps: TrayDeps) {
    let image = nativeImage.createFromPath(deps.iconPath)
    if (process.platform === 'darwin') {
      image = image.resize({ width: 18, height: 18 })
      image.setTemplateImage(true)
    } else {
      image = image.resize({ width: 16, height: 16 })
    }
    this.tray = new Tray(image)
    this.tray.setToolTip('Paperboard')
    this.tray.on('click', () => deps.showWindow())
  }

  /** Rebuilds the menu only when a label actually changes (timer state, mini clock or language). */
  update(state: TimerState | null = this.lastState): void {
    if (!state) return
    this.lastState = state
    const running = state.status === 'running'
    const label = mt(running ? 'tray.pause' : state.status === 'paused' ? 'tray.resume' : 'tray.start')
    const miniOpen = this.deps.isMiniOpen()
    const key = `${mainTranslator().locale}|${label}|${miniOpen}`
    if (key !== this.lastKey) {
      this.lastKey = key
      this.tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: mt('tray.show'), click: () => this.deps.showWindow() },
          {
            label: mt('tray.quickAdd'),
            accelerator: 'CommandOrControl+Shift+Space',
            click: () => this.deps.quickAdd()
          },
          { type: 'separator' },
          { label, click: () => this.deps.toggleTimer() },
          { label: mt('tray.mini'), type: 'checkbox', checked: miniOpen, click: () => this.deps.toggleMini() },
          { type: 'separator' },
          { label: mt('tray.quit'), click: () => this.deps.quit() }
        ])
      )
    }
    const mode = mt(MODE_KEY[state.mode])
    const tip =
      state.status === 'idle'
        ? 'Paperboard'
        : `Paperboard · ${
            running && state.endsAt
              ? mt('tray.tipRunning', {
                  mode,
                  time: createFormatter(mainTranslator()).time(new Date(state.endsAt), this.deps.hour12())
                })
              : mt('tray.tipPaused', { mode, time: formatCountdown(state.remainingMs) })
          }`
    this.tray.setToolTip(tip)
  }

  destroy(): void {
    this.tray.destroy()
  }
}
