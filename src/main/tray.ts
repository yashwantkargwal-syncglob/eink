import { Menu, nativeImage, Tray } from 'electron'
import { formatCountdown } from '@shared/date'
import type { TimerState } from '@shared/types'

export interface TrayDeps {
  iconPath: string
  showWindow: () => void
  toggleTimer: () => void
  quit: () => void
}

const MODE_LABEL = { focus: 'Focus', short: 'Short break', long: 'Long break' } as const

export class AppTray {
  private tray: Tray
  private lastKey = ''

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

  /** Rebuilds the menu only when the label actually changes. */
  update(state: TimerState): void {
    const running = state.status === 'running'
    const label = running ? 'Pause focus' : state.status === 'paused' ? 'Resume focus' : 'Start focus'
    const key = `${label}|${state.mode}`
    if (key !== this.lastKey) {
      this.lastKey = key
      this.tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Show window', click: () => this.deps.showWindow() },
          { type: 'separator' },
          { label, click: () => this.deps.toggleTimer() },
          { type: 'separator' },
          { label: 'Quit Paperboard', click: () => this.deps.quit() }
        ])
      )
    }
    const tip =
      state.status === 'idle'
        ? 'Paperboard'
        : `Paperboard · ${MODE_LABEL[state.mode]} ${running ? 'running' : 'paused'}${
            running && state.endsAt
              ? ` · ends ${new Date(state.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : ` · ${formatCountdown(state.remainingMs)} left`
          }`
    this.tray.setToolTip(tip)
  }

  destroy(): void {
    this.tray.destroy()
  }
}
