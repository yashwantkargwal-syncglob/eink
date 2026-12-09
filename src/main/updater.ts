import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { AppUpdater } from 'electron-updater'
import type { UpdateStatus } from '@shared/types'

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

/**
 * Auto-update through electron-updater and GitHub Releases (see `publish` in electron-builder.yml).
 * Only active in builds from the release workflow (they contain app-update.yml). Dev runs, tests
 * and local builds never update.
 */
export class Updater {
  private status: UpdateStatus
  private updater: AppUpdater | null = null
  private interval: NodeJS.Timeout | null = null
  private readonly enabled: boolean

  constructor(private readonly onStatus: (s: UpdateStatus) => void) {
    this.enabled =
      app.isPackaged &&
      !process.env['PAPERBOARD_USER_DATA'] &&
      !process.env['PAPERBOARD_NO_UPDATE'] &&
      // Only builds made by the release workflow know where to update from.
      existsSync(join(process.resourcesPath, 'app-update.yml')) &&
      process.platform !== 'darwin' // macOS updates need a signed app
    this.status = { state: this.enabled ? 'idle' : 'disabled' }
  }

  get(): UpdateStatus {
    return this.status
  }

  /** Turns background checks on or off (the "Automatic updates" setting). */
  setAuto(on: boolean): void {
    if (!this.enabled) return
    if (on && !this.interval) {
      void this.check()
      this.interval = setInterval(() => void this.check(), CHECK_EVERY_MS)
    } else if (!on && this.interval) {
      clearInterval(this.interval)
      this.interval = null
    }
  }

  async check(): Promise<UpdateStatus> {
    if (!this.enabled) return this.status
    if (this.status.state === 'checking' || this.status.state === 'downloading') return this.status
    if (this.status.state === 'downloaded') return this.status
    try {
      const u = await this.load()
      this.set({ state: 'checking' })
      await u.checkForUpdates()
    } catch (err) {
      this.set({ state: 'error', message: shortError(err) })
    }
    return this.status
  }

  install(): void {
    if (this.status.state === 'downloaded' && this.updater) this.updater.quitAndInstall(false, true)
  }

  dispose(): void {
    if (this.interval) clearInterval(this.interval)
    this.interval = null
  }

  private set(s: UpdateStatus): void {
    this.status = s
    this.onStatus(s)
  }

  private async load(): Promise<AppUpdater> {
    if (this.updater) return this.updater
    const { autoUpdater } = await import('electron-updater')
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.logger = null
    autoUpdater.on('update-available', (info) => this.set({ state: 'available', version: info.version }))
    autoUpdater.on('update-not-available', () => this.set({ state: 'not-available' }))
    autoUpdater.on('download-progress', (p) =>
      this.set({ state: 'downloading', percent: Math.round(p.percent), version: this.status.version })
    )
    autoUpdater.on('update-downloaded', (info) => this.set({ state: 'downloaded', version: info.version }))
    autoUpdater.on('error', (err) => this.set({ state: 'error', message: shortError(err) }))
    this.updater = autoUpdater
    return autoUpdater
  }
}

function shortError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  const line = msg.split('\n')[0] ?? msg
  return line.length > 140 ? `${line.slice(0, 139)}…` : line
}
