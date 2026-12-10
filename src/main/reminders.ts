/*
 * Event notifications:
 *  - a reminder before an event starts (Settings → Event reminders),
 *  - a "Was it completed?" question with Done / Not done buttons when it ends (Settings → Ask if done).
 * Pure scheduling logic lives in dueReminders() so it can be tested without Electron.
 */

import { addDays, toISODate } from '@shared/date'
import { createFormatter, type Translator } from '@shared/i18n'
import { ALL_DAY_REMIND, atTime as at, occurrenceEnd, summarize } from '@shared/progress'
import { expandEvents } from '@shared/recurrence'
import type { CalendarEvent, EventCheckin, ProgressData, Settings } from '@shared/types'
import type { Repos } from './db'

/** How long after its time a notification may still be shown (e.g. the app was started late). */
const START_GRACE_MS = 5 * 60_000
const ALL_DAY_GRACE_MS = 4 * 60 * 60_000
const ASK_GRACE_MS = 2 * 60 * 60_000
/** At most this many notifications at once; the rest wait in Progress → "Did these happen?". */
const MAX_PER_TICK = 4
const SENT_KEY = '__reminders_sent'
/** The weekly review comes on Sunday from this time until midnight. */
export const REVIEW_TIME = '18:00'

export interface ReminderNote {
  kind: 'start' | 'checkin' | 'review'
  /** Unique per event, occurrence date and kind. Each key is shown once. */
  key: string
  eventId: number
  date: string
  title: string
  body: string
}

export interface DueInput {
  now: Date
  events: readonly CalendarEvent[]
  settings: Pick<Settings, 'eventReminder' | 'eventCheckin' | 'hour12'>
  /** Keys already shown. */
  sent: ReadonlySet<string>
  /** Answer already given for an occurrence? */
  answered: (eventId: number, date: string) => boolean
  tr: Translator
}

/** The notifications that should be shown now, oldest first. */
export function dueReminders(input: DueInput): ReminderNote[] {
  const { now, events, settings, sent, answered, tr } = input
  const fmt = createFormatter(tr)
  const today = toISODate(now)
  const t = now.getTime()
  const out: { at: number; note: ReminderNote }[] = []
  const time = (hhmm: string): string => fmt.time(hhmm, settings.hour12)

  for (const { event: e, date } of expandEvents(events, addDays(today, -1), today)) {
    if (settings.eventReminder !== 'off') {
      const key = `start:${e.id}:${date}`
      const start = at(date, e.time ?? ALL_DAY_REMIND)
      const from = e.time ? start.getTime() - settings.eventReminder * 60_000 : start.getTime()
      const until = e.time ? Math.max(start.getTime(), from) + START_GRACE_MS : from + ALL_DAY_GRACE_MS
      if (t >= from && t < until && !sent.has(key)) {
        const mins = Math.ceil((start.getTime() - t) / 60_000)
        const body = !e.time
          ? tr.t('notify.eventAllDay')
          : mins <= 0
            ? tr.t('notify.eventNow', { time: time(e.time) })
            : tr.tn('notify.eventSoon', mins, { time: time(e.time) })
        out.push({
          at: from,
          note: {
            kind: 'start',
            key,
            eventId: e.id,
            date,
            title: e.title || tr.t('common.noTitle'),
            body: e.location ? `${body} · ${e.location}` : body
          }
        })
      }
    }
    if (settings.eventCheckin) {
      const key = `checkin:${e.id}:${date}`
      const end = occurrenceEnd(e, date).getTime()
      if (t >= end && t < end + ASK_GRACE_MS && !sent.has(key) && !answered(e.id, date)) {
        const day = fmt.relativeDay(date, today)
        const when = e.time
          ? `${day} · ${time(e.time)}${e.end_time ? `–${time(e.end_time)}` : ''}`
          : `${day} · ${tr.t('common.allDay')}`
        out.push({
          at: end,
          note: {
            kind: 'checkin',
            key,
            eventId: e.id,
            date,
            title: tr.t('notify.checkinTitle', { title: e.title || tr.t('common.noTitle') }),
            body: tr.t('notify.checkinBody', { when })
          }
        })
      }
    }
  }
  return out.sort((a, b) => a.at - b.at).map((x) => x.note)
}

/** Hours and minutes, like the Progress page. */
function duration(tr: Translator, minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? tr.t('progress.hoursMinutes', { h, m }) : tr.t('progress.minutes', { m })
}

/**
 * The Sunday-evening review of the last seven days (today included), or null when it is not
 * Sunday evening or it was shown already.
 */
export function weeklyReview(
  now: Date,
  sent: ReadonlySet<string>,
  data: (from: string, to: string) => ProgressData,
  tr: Translator
): ReminderNote | null {
  if (now.getDay() !== 0) return null
  const today = toISODate(now)
  if (now.getTime() < at(today, REVIEW_TIME).getTime()) return null
  const key = `review:${today}`
  if (sent.has(key)) return null
  const from = addDays(today, -6)
  const s = summarize(data(from, today), from, today, today)
  const parts = [
    tr.tn('notify.reviewDone', s.total),
    tr.t('notify.reviewFocus', { time: duration(tr, s.focusMinutes) })
  ]
  if (s.rate !== null) parts.push(tr.t('notify.reviewEvents', { pct: Math.round(s.rate * 100) }))
  if (s.habitChecks > 0) parts.push(tr.tn('notify.reviewHabits', s.habitChecks))
  return {
    kind: 'review',
    key,
    eventId: 0,
    date: today,
    title: tr.t('notify.reviewTitle'),
    body: `${parts.join(' · ')}. ${tr.t('notify.reviewOpen')}`
  }
}

/** Runs the schedule every 30 seconds and remembers what was shown (across restarts). */
export class EventReminders {
  private handle: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly repos: Repos,
    private readonly tr: () => Translator,
    private readonly show: (note: ReminderNote) => void,
    private readonly clock: () => Date = () => new Date()
  ) {}

  start(): void {
    this.tick()
    this.handle = setInterval(() => this.tick(), 30_000)
  }

  dispose(): void {
    if (this.handle) clearInterval(this.handle)
    this.handle = null
  }

  /** Shows what is due now. Returns the notes that were shown (for tests). */
  tick(): ReminderNote[] {
    const settings = this.repos.settings.getAll()
    if (settings.eventReminder === 'off' && !settings.eventCheckin && !settings.weeklyReview) return []
    const now = this.clock()
    const stored = this.repos.settings.getRaw<Record<string, string>>(SENT_KEY) ?? {}
    const answered = new Set(
      this.repos.checkins.list(addDays(toISODate(now), -1)).map((c: EventCheckin) => `${c.event_id}:${c.date}`)
    )
    const due = dueReminders({
      now,
      events: this.repos.events.list(),
      settings,
      sent: new Set(Object.keys(stored)),
      answered: (id, date) => answered.has(`${id}:${date}`),
      tr: this.tr()
    })
    if (settings.weeklyReview) {
      const review = weeklyReview(
        now,
        new Set(Object.keys(stored)),
        (from, to) => this.repos.progress.get(from, to),
        this.tr()
      )
      if (review) due.unshift(review)
    }
    // Keys are kept for three days, which covers every window above.
    const keepFrom = addDays(toISODate(now), -3)
    const next: Record<string, string> = {}
    for (const [k, d] of Object.entries(stored)) if (d >= keepFrom) next[k] = d
    const shown = due.slice(0, MAX_PER_TICK)
    for (const n of shown) next[n.key] = n.date
    // Anything beyond the limit is marked too, so a backlog never arrives as a burst later.
    for (const n of due.slice(MAX_PER_TICK)) next[n.key] = n.date
    if (due.length || Object.keys(next).length !== Object.keys(stored).length) {
      this.repos.settings.setRaw(SENT_KEY, next)
    }
    for (const n of shown) {
      try {
        this.show(n)
      } catch {
        /* a failed notification must not stop the schedule */
      }
    }
    return shown
  }
}
