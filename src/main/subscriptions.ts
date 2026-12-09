import { net } from 'electron'
import { parseIcs } from '@shared/ics'
import type { Subscription, SubscriptionCreate } from '@shared/types'
import type { Repos } from './db'
import { mt } from './i18n'

/** Downloads a calendar file and returns its text. */
export type FetchText = (url: string) => Promise<string>

export const SYNC_EVERY_MS = 30 * 60 * 1000
const FIRST_SYNC_DELAY_MS = 3000
const MAX_BYTES = 20 * 1024 * 1024
const TIMEOUT_MS = 30_000

/** Downloads an .ics file over HTTPS with Chromium's network stack (system proxy, certificates). */
export const fetchCalendar: FetchText = async (url) => {
  const res = await net.fetch(url, {
    headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1' },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  if (!res.ok) throw new Error(res.status === 404 ? 'HTTP 404 (wrong or reset address?)' : `HTTP ${res.status}`)
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('file is larger than 20 MB')
  const text = await res.text()
  if (text.length > MAX_BYTES) throw new Error('file is larger than 20 MB')
  return text
}

/**
 * One-way sync of linked calendars (e.g. Google Calendar's "secret address in iCal format"):
 * on start, every 30 minutes, after the computer wakes up, and on demand.
 * A failed download keeps the events from the last good sync.
 */
export class CalendarSync {
  private interval: NodeJS.Timeout | null = null
  private first: NodeJS.Timeout | null = null
  private readonly inFlight = new Map<number, Promise<Subscription | null>>()

  constructor(
    private readonly repos: Repos,
    private readonly fetchText: FetchText,
    /** Called after events changed, to refresh every window. */
    private readonly onChange: () => void
  ) {}

  start(): void {
    this.first = setTimeout(() => void this.syncAll(), FIRST_SYNC_DELAY_MS)
    this.interval = setInterval(() => void this.syncAll(), SYNC_EVERY_MS)
  }

  dispose(): void {
    if (this.first) clearTimeout(this.first)
    if (this.interval) clearInterval(this.interval)
    this.first = this.interval = null
  }

  /** Links a calendar. Downloads it first, so a wrong address is reported and nothing is saved. */
  async add(input: SubscriptionCreate): Promise<Subscription> {
    if (this.repos.subscriptions.hasUrl(input.url)) throw new Error(mt('error.subDuplicate'))
    const events = await this.download(input.url)
    // Another add of the same address may have finished while this one was downloading.
    if (this.repos.subscriptions.hasUrl(input.url)) throw new Error(mt('error.subDuplicate'))
    const sub = this.repos.subscriptions.add(input)
    this.repos.subscriptions.replaceEvents(sub.id, events)
    this.onChange()
    return this.repos.subscriptions.get(sub.id)!
  }

  /** Syncs one calendar. Never throws: a failure is stored on the subscription and shown in Settings. */
  syncOne(id: number): Promise<Subscription | null> {
    const running = this.inFlight.get(id)
    if (running) return running
    const job = this.run(id).finally(() => this.inFlight.delete(id))
    this.inFlight.set(id, job)
    return job
  }

  async syncAll(): Promise<Subscription[]> {
    await Promise.all(this.repos.subscriptions.list().map((s) => this.syncOne(s.id)))
    return this.repos.subscriptions.list()
  }

  private async run(id: number): Promise<Subscription | null> {
    const sub = this.repos.subscriptions.get(id)
    if (!sub) return null
    try {
      const events = await this.download(sub.url)
      // The calendar may have been removed while downloading.
      if (!this.repos.subscriptions.get(id)) return null
      this.repos.subscriptions.replaceEvents(id, events)
      this.onChange()
    } catch (err) {
      if (this.repos.subscriptions.get(id)) {
        this.repos.subscriptions.markFailed(id, err instanceof Error ? err.message : String(err))
        this.onChange()
      }
    }
    return this.repos.subscriptions.get(id)
  }

  private async download(url: string): Promise<ReturnType<typeof parseIcs>['events']> {
    let text: string
    try {
      text = await this.fetchText(url)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      throw new Error(mt('error.subFetch', { message }), { cause: err })
    }
    try {
      return parseIcs(text).events
    } catch {
      throw new Error(mt('error.notIcs'))
    }
  }
}
