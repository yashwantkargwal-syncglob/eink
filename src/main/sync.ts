/*
 * Sync folder: keeps a copy of all data in a folder that a cloud drive (OneDrive, Google Drive,
 * Dropbox) syncs between computers. Each computer writes Paperboard-sync.json after its own
 * changes and reads it when another computer has written a newer one. The last writer wins; when
 * this computer had unsynced changes, they are first saved next to it as a conflict copy.
 */

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import type { BackupData, SyncStatus } from '@shared/types'
import { backup as validateBackup, isObject } from '@shared/validate'
import type { Repos } from './db'

export const SYNC_FILE = 'Paperboard-sync.json'
const STATE_KEY = '__sync'
const POLL_MS = 60_000
const DEBOUNCE_MS = 5_000

interface SyncState {
  folder: string | null
  /** Random id of this computer. */
  device: string
  last_sync: string | null
  last_error: string | null
  last_conflict: string | null
  /** `written_at` of the newest file this computer wrote or read. */
  seen: string | null
  /** Local changes not written to the folder yet. */
  dirty: boolean
}

interface SyncMeta {
  device: string
  device_name: string
  written_at: string
}

type SyncFile = BackupData & { sync: SyncMeta }

export interface FolderSyncDeps {
  repos: Repos
  /** Another computer's data was imported: reload every window. */
  onImported: () => void
  onStatus: (s: SyncStatus) => void
  clock?: () => Date
  deviceName?: string
}

function readMeta(v: unknown): SyncMeta | null {
  if (!isObject(v) || !isObject(v.sync)) return null
  const { device, device_name, written_at } = v.sync
  if (typeof device !== 'string' || typeof written_at !== 'string') return null
  return { device, device_name: typeof device_name === 'string' ? device_name : '', written_at }
}

/** A file name part made of safe characters only. */
function safe(s: string): string {
  return s.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) || 'device'
}

export class FolderSync {
  private state: SyncState
  private poll: ReturnType<typeof setInterval> | null = null
  private debounce: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private readonly clock: () => Date
  private readonly deviceName: string

  constructor(private readonly deps: FolderSyncDeps) {
    this.clock = deps.clock ?? (() => new Date())
    this.deviceName = deps.deviceName ?? hostname()
    const saved = deps.repos.settings.getRaw<Partial<SyncState>>(STATE_KEY) ?? {}
    this.state = {
      folder: typeof saved.folder === 'string' ? saved.folder : null,
      device: typeof saved.device === 'string' ? saved.device : randomUUID(),
      last_sync: typeof saved.last_sync === 'string' ? saved.last_sync : null,
      last_error: typeof saved.last_error === 'string' ? saved.last_error : null,
      last_conflict: typeof saved.last_conflict === 'string' ? saved.last_conflict : null,
      seen: typeof saved.seen === 'string' ? saved.seen : null,
      dirty: saved.dirty === true
    }
    this.save()
  }

  status(): SyncStatus {
    const { folder, last_sync, last_error, last_conflict } = this.state
    return { folder, last_sync, last_error, last_conflict }
  }

  /** Starts polling the folder (every minute). */
  start(): void {
    if (this.poll) return
    this.poll = setInterval(() => void this.run(), POLL_MS)
    void this.run()
  }

  dispose(): void {
    if (this.poll) clearInterval(this.poll)
    if (this.debounce) clearTimeout(this.debounce)
    this.poll = null
    this.debounce = null
  }

  /**
   * Starts syncing to a folder. If the folder already holds another computer's data, that data is
   * used (this computer's data is saved first as a conflict copy); otherwise this computer's data
   * is written there.
   */
  async choose(folder: string): Promise<SyncStatus> {
    this.update({
      folder,
      seen: null,
      dirty: !this.deps.repos.data.isEmpty(),
      last_error: null,
      last_conflict: null
    })
    await this.run()
    return this.status()
  }

  stop(): SyncStatus {
    if (this.debounce) clearTimeout(this.debounce)
    this.debounce = null
    this.update({ folder: null, seen: null, dirty: false, last_error: null, last_sync: null, last_conflict: null })
    return this.status()
  }

  /** Local data changed: write it to the folder a few seconds later. */
  changed(): void {
    if (!this.state.folder) return
    if (!this.state.dirty) this.update({ dirty: true })
    if (this.debounce) clearTimeout(this.debounce)
    this.debounce = setTimeout(() => {
      this.debounce = null
      void this.run()
    }, DEBOUNCE_MS)
  }

  /** Syncs now: reads a newer file from another computer, or writes local changes. */
  async syncNow(): Promise<SyncStatus> {
    await this.run(true)
    return this.status()
  }

  /** On quit: writes pending local changes right away (synchronously). */
  flushOnQuit(): void {
    if (!this.state.folder || !this.state.dirty) return
    try {
      const { text, meta } = this.serialize()
      mkdirSync(this.state.folder, { recursive: true })
      const file = join(this.state.folder, SYNC_FILE)
      writeFileSync(`${file}.tmp`, text, 'utf8')
      renameSync(`${file}.tmp`, file)
      this.update({ seen: meta.written_at, dirty: false, last_sync: meta.written_at })
    } catch {
      /* keep dirty: it is written at the next start */
    }
  }

  /* ---------------- internals ---------------- */

  private run(force = false): Promise<void> {
    if (this.running) return this.running
    this.running = this.step(force).finally(() => {
      this.running = null
    })
    return this.running
  }

  private async step(force: boolean): Promise<void> {
    const folder = this.state.folder
    if (!folder) return
    try {
      const file = join(folder, SYNC_FILE)
      const remote = await this.readRemote(file)
      if (remote && remote.meta.device !== this.state.device && remote.meta.written_at !== this.state.seen) {
        this.importRemote(folder, remote.data, remote.meta)
      } else if (this.state.dirty || !remote || force) {
        if (!existsSync(folder)) throw new Error(`Folder not found: ${folder}`)
        const { text, meta } = this.serialize()
        await writeFile(`${file}.tmp`, text, 'utf8')
        await rename(`${file}.tmp`, file)
        this.update({ seen: meta.written_at, dirty: false })
      }
      this.update({ last_sync: this.clock().toISOString(), last_error: null })
    } catch (err) {
      this.update({ last_error: err instanceof Error ? err.message : String(err) })
    }
  }

  private async readRemote(file: string): Promise<{ data: BackupData; meta: SyncMeta } | null> {
    try {
      await stat(file)
    } catch {
      return null
    }
    const raw: unknown = JSON.parse(await readFile(file, 'utf8'))
    const meta = readMeta(raw)
    if (!meta) throw new Error(`${SYNC_FILE} is not a Paperboard sync file`)
    return { data: validateBackup(raw), meta }
  }

  private importRemote(folder: string, data: BackupData, meta: SyncMeta): void {
    const { repos } = this.deps
    let conflict: string | null = null
    if (this.state.dirty) {
      // Local changes that never reached the folder: keep them in a file instead of losing them.
      const stamp = this.clock().toISOString().replace(/[:.]/g, '-')
      conflict = join(folder, `Paperboard-conflict-${safe(this.deviceName)}-${stamp}.json`)
      writeFileSync(conflict, JSON.stringify(repos.data.exportAll(), null, 2), 'utf8')
    }
    repos.data.importAll(data)
    this.update({ seen: meta.written_at, dirty: false, ...(conflict ? { last_conflict: conflict } : {}) })
    this.deps.onImported()
  }

  private serialize(): { text: string; meta: SyncMeta } {
    let at = this.clock().toISOString()
    // Two writes in the same millisecond must still look different to the other computer.
    if (at === this.state.seen) at = new Date(this.clock().getTime() + 1).toISOString()
    const meta: SyncMeta = { device: this.state.device, device_name: this.deviceName, written_at: at }
    const body: SyncFile = { ...this.deps.repos.data.exportAll(), sync: meta }
    return { text: JSON.stringify(body), meta }
  }

  private update(patch: Partial<SyncState>): void {
    const before = JSON.stringify(this.status())
    this.state = { ...this.state, ...patch }
    this.save()
    if (JSON.stringify(this.status()) !== before) this.deps.onStatus(this.status())
  }

  private save(): void {
    this.deps.repos.settings.setRaw(STATE_KEY, this.state)
  }
}

/** True if `folder` exists and is a directory. */
export function isFolder(folder: string): boolean {
  try {
    return statSync(folder).isDirectory()
  } catch {
    return false
  }
}
