/* Date helpers. All "ISO dates" here are local calendar dates in YYYY-MM-DD form. */

import type { WeekStart } from './types'

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
] as const

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

const pad = (n: number): string => String(n).padStart(2, '0')

/** Local calendar date of `d` as YYYY-MM-DD. */
export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function isValidISODate(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = ISO_DATE_RE.exec(s)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1) return false
  return d <= daysInMonth(y, mo - 1)
}

export function isValidTime(s: unknown): s is string {
  return typeof s === 'string' && TIME_RE.test(s)
}

/** Parses YYYY-MM-DD to a Date at local midnight. Throws on invalid input. */
export function parseISODate(s: string): Date {
  if (!isValidISODate(s)) throw new Error(`Invalid date: ${s}`)
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate()
}

export function addDays(iso: string, n: number): string {
  const d = parseISODate(iso)
  d.setDate(d.getDate() + n)
  return toISODate(d)
}

/** Whole calendar days from `from` to `to` (positive if `to` is later). DST safe. */
export function diffDays(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** "Mon 12 Dec" (adds the year if it differs from `today`). */
export function formatShortDate(iso: string, today?: string): string {
  const d = parseISODate(iso)
  const base = `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`
  if (today && today.slice(0, 4) !== iso.slice(0, 4)) return `${base} ${d.getFullYear()}`
  return base
}

/** "Wednesday, 9 December 2026" */
export function formatLongDate(iso: string): string {
  const d = parseISODate(iso)
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** Due label: Today / Tomorrow / Yesterday / short date. */
export function relativeDayLabel(iso: string, today: string): string {
  const diff = diffDays(today, iso)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return formatShortDate(iso, today)
}

/** Distance label: Today / Tomorrow / Yesterday / In N days / N days ago. */
export function relativeDistance(iso: string, today: string): string {
  const diff = diffDays(today, iso)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return diff > 0 ? `In ${diff} days` : `${-diff} days ago`
}

export interface DueInfo {
  label: string
  overdue: boolean
}

export function dueInfo(due: string | null, done: boolean, today: string): DueInfo | null {
  if (!due) return null
  const label = relativeDayLabel(due, today)
  const overdue = !done && diffDays(today, due) < 0
  return { label: overdue ? `Overdue · ${label}` : label, overdue }
}

/** 42 ISO dates (6 weeks) covering the given month, starting on the configured weekday. */
export function monthGrid(year: number, month0: number, weekStart: WeekStart): string[] {
  const first = new Date(year, month0, 1)
  const startDow = weekStart === 'mon' ? 1 : 0
  const offset = (first.getDay() - startDow + 7) % 7
  const start = new Date(year, month0, 1 - offset)
  const days: string[] = []
  for (let i = 0; i < 42; i++) {
    days.push(toISODate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)))
  }
  return days
}

/** Weekday short names in display order. */
export function weekdayHeaders(weekStart: WeekStart): string[] {
  const names = WEEKDAYS.map((w) => w.slice(0, 3))
  return weekStart === 'mon' ? [...names.slice(1), names[0]] : names
}

/** "14:05" or "2:05 PM". Accepts HH:MM or a Date. */
export function formatTime(t: string | Date, hour12: boolean): string {
  let h: number
  let m: number
  if (typeof t === 'string') {
    ;[h, m] = t.split(':').map(Number)
  } else {
    h = t.getHours()
    m = t.getMinutes()
  }
  if (!hour12) return `${pad(h)}:${pad(m)}`
  const suffix = h < 12 ? 'AM' : 'PM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${pad(m)} ${suffix}`
}

/** mm:ss for a duration in ms (rounded up, so 0.4 s shows as 00:01). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${pad(m)}:${pad(s)}`
}

/** Day of the year, 1-based. */
export function dayOfYear(d: Date): number {
  const start = Date.UTC(d.getFullYear(), 0, 0)
  const now = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.round((now - start) / 86_400_000)
}

/** ISO timestamp of local midnight at the start of `d`'s day. */
export function startOfDayIso(d: Date): string {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString()
}

/** "just now", "5 min ago", "2 h ago", or a short date. */
export function formatEdited(iso: string, now: Date): string {
  const then = new Date(iso)
  const diffMin = Math.floor((now.getTime() - then.getTime()) / 60_000)
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin} min ago`
  const diffH = Math.floor(diffMin / 60)
  if (diffH < 24 && toISODate(then) === toISODate(now)) return `${diffH} h ago`
  return formatShortDate(toISODate(then), toISODate(now))
}
