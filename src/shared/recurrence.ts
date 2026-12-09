/*
 * Repeating events, using a practical subset of RFC 5545 RRULE:
 *   FREQ (DAILY|WEEKLY|MONTHLY|YEARLY), INTERVAL, COUNT, UNTIL, BYDAY (with ordinals such as 2TU or -1FR),
 *   BYMONTHDAY (incl. negative), BYMONTH, BYSETPOS, WKST.
 * This covers every repeat option Google Calendar offers, and the rules found in most .ics files.
 * All dates are local calendar dates (YYYY-MM-DD); arithmetic uses UTC day numbers, so DST never matters.
 */

import { isValidISODate } from './date'
import type { CalendarEvent, Occurrence } from './types'

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'
export type Weekday = 'SU' | 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA'

/** Index = JavaScript getDay() (0 = Sunday). */
export const WEEKDAY_CODES: readonly Weekday[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

export interface ByDay {
  day: Weekday
  /** 1..5 = first..fifth, -1 = last (only meaningful for MONTHLY/YEARLY). */
  n?: number
}

export interface Rule {
  freq: Freq
  interval: number
  byDay?: ByDay[]
  byMonthDay?: number[]
  byMonth?: number[]
  bySetPos?: number[]
  count?: number
  /** Inclusive end date, YYYY-MM-DD. */
  until?: string
  wkst?: Weekday
}

export class RRuleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RRuleError'
  }
}

const FREQS: readonly Freq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']
const MAX_COUNT = 10_000
const MAX_INTERVAL = 1000
const MAX_ITERATIONS = 200_000

/* ---------------- day numbers ---------------- */

const DAY_MS = 86_400_000

export function dayNum(iso: string): number {
  const y = Number(iso.slice(0, 4))
  const m = Number(iso.slice(5, 7))
  const d = Number(iso.slice(8, 10))
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}

export function isoFromDayNum(n: number): string {
  const d = new Date(n * DAY_MS)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 0 = Sunday … 6 = Saturday. 1970-01-01 was a Thursday. */
export function weekdayOfDayNum(n: number): number {
  return (((n % 7) + 7 + 4) % 7) as number
}

function ymdOf(n: number): [number, number, number] {
  const d = new Date(n * DAY_MS)
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]
}

function dayNumOf(y: number, m0: number, d: number): number {
  return Math.round(Date.UTC(y, m0, d) / DAY_MS)
}

function daysIn(y: number, m0: number): number {
  return new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate()
}

/** The nth (1..5, or -1 = last) given weekday of a month, or null if it doesn't exist. */
function nthWeekday(y: number, m0: number, weekday: number, n: number): number | null {
  if (n > 0) {
    const first = dayNumOf(y, m0, 1)
    const offset = (weekday - weekdayOfDayNum(first) + 7) % 7
    const day = 1 + offset + (n - 1) * 7
    return day <= daysIn(y, m0) ? first + offset + (n - 1) * 7 : null
  }
  const lastDay = daysIn(y, m0)
  const last = dayNumOf(y, m0, lastDay)
  const back = (weekdayOfDayNum(last) - weekday + 7) % 7
  const day = lastDay - back + (n + 1) * 7
  return day >= 1 ? last - back + (n + 1) * 7 : null
}

/* ---------------- parse / format ---------------- */

function int(v: string, what: string, min: number, max: number): number {
  if (!/^[+-]?\d+$/.test(v)) throw new RRuleError(`${what} must be a number`)
  const n = Number(v)
  if (n < min || n > max) throw new RRuleError(`${what} out of range`)
  return n
}

function list<T>(v: string, fn: (x: string) => T): T[] {
  const parts = v.split(',').filter(Boolean)
  if (parts.length === 0) throw new RRuleError('empty list')
  return parts.map(fn)
}

/**
 * Parses an RRULE value. `strict` (default) rejects parts this app does not understand; the .ics importer
 * uses strict = false, which drops them (e.g. BYHOUR) so the rest of the rule still works.
 */
export function parseRRule(input: string, strict = true): Rule {
  const value = input.trim().replace(/^RRULE:/i, '')
  if (!value) throw new RRuleError('Empty rule')
  const rule: Partial<Rule> = { interval: 1 }
  for (const part of value.split(';')) {
    if (!part) continue
    const eq = part.indexOf('=')
    if (eq < 1) throw new RRuleError(`Bad rule part "${part}"`)
    const key = part.slice(0, eq).toUpperCase()
    const v = part.slice(eq + 1).toUpperCase()
    switch (key) {
      case 'FREQ':
        if (!FREQS.includes(v as Freq)) throw new RRuleError(`Unsupported frequency ${v}`)
        rule.freq = v as Freq
        break
      case 'INTERVAL':
        rule.interval = int(v, 'INTERVAL', 1, MAX_INTERVAL)
        break
      case 'COUNT':
        rule.count = int(v, 'COUNT', 1, MAX_COUNT)
        break
      case 'UNTIL': {
        const m = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/.exec(v)
        const iso = m ? `${m[1]}-${m[2]}-${m[3]}` : ''
        if (!isValidISODate(iso)) throw new RRuleError('Bad UNTIL')
        rule.until = iso
        break
      }
      case 'BYDAY':
        rule.byDay = list(v, (x) => {
          const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x)
          if (!m) throw new RRuleError(`Bad BYDAY "${x}"`)
          const bd: ByDay = { day: m[2] as Weekday }
          if (m[1]) {
            const n = Number(m[1])
            if (n === 0 || n < -5 || n > 5) {
              if (strict) throw new RRuleError('BYDAY ordinal out of range')
              return bd
            }
            bd.n = n
          }
          return bd
        })
        break
      case 'BYMONTHDAY':
        rule.byMonthDay = list(v, (x) => {
          const n = int(x, 'BYMONTHDAY', -31, 31)
          if (n === 0) throw new RRuleError('BYMONTHDAY cannot be 0')
          return n
        })
        break
      case 'BYMONTH':
        rule.byMonth = list(v, (x) => int(x, 'BYMONTH', 1, 12))
        break
      case 'BYSETPOS':
        rule.bySetPos = list(v, (x) => {
          const n = int(x, 'BYSETPOS', -366, 366)
          if (n === 0) throw new RRuleError('BYSETPOS cannot be 0')
          return n
        })
        break
      case 'WKST':
        if (!WEEKDAY_CODES.includes(v as Weekday)) throw new RRuleError('Bad WKST')
        rule.wkst = v as Weekday
        break
      default:
        if (strict) throw new RRuleError(`Unsupported rule part ${key}`)
    }
  }
  if (!rule.freq) throw new RRuleError('FREQ is required')
  if (rule.count !== undefined && rule.until !== undefined) {
    if (strict) throw new RRuleError('COUNT and UNTIL cannot both be set')
    delete rule.until
  }
  return rule as Rule
}

export function formatRRule(r: Rule): string {
  const parts = [`FREQ=${r.freq}`]
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`)
  if (r.byDay?.length) parts.push(`BYDAY=${r.byDay.map((b) => `${b.n ?? ''}${b.day}`).join(',')}`)
  if (r.byMonthDay?.length) parts.push(`BYMONTHDAY=${r.byMonthDay.join(',')}`)
  if (r.byMonth?.length) parts.push(`BYMONTH=${r.byMonth.join(',')}`)
  if (r.bySetPos?.length) parts.push(`BYSETPOS=${r.bySetPos.join(',')}`)
  if (r.wkst && r.wkst !== 'MO') parts.push(`WKST=${r.wkst}`)
  if (r.count !== undefined) parts.push(`COUNT=${r.count}`)
  else if (r.until) parts.push(`UNTIL=${r.until.replace(/-/g, '')}`)
  return parts.join(';')
}

/** Normalises a rule string (parses and re-formats). Throws RRuleError if invalid. */
export function normalizeRRule(input: string, strict = true): string {
  return formatRRule(parseRRule(input, strict))
}

/* ---------------- expansion ---------------- */

function setPos(cands: number[], pos: number[] | undefined): number[] {
  if (!pos?.length) return cands
  const out = new Set<number>()
  for (const p of pos) {
    const v = p > 0 ? cands[p - 1] : cands[cands.length + p]
    if (v !== undefined) out.add(v)
  }
  return [...out].sort((a, b) => a - b)
}

function daysOfMonth(y: number, m0: number, rule: Rule, startDay: number): number[] {
  const dim = daysIn(y, m0)
  let days: number[] | null = null
  if (rule.byMonthDay?.length) {
    days = rule.byMonthDay
      .map((d) => (d > 0 ? d : dim + d + 1))
      .filter((d) => d >= 1 && d <= dim)
      .map((d) => dayNumOf(y, m0, d))
  }
  if (rule.byDay?.length) {
    const byDay: number[] = []
    for (const bd of rule.byDay) {
      const wd = WEEKDAY_CODES.indexOf(bd.day)
      if (bd.n !== undefined) {
        const n = nthWeekday(y, m0, wd, bd.n)
        if (n !== null) byDay.push(n)
      } else {
        const first = dayNumOf(y, m0, 1)
        for (let d = first + ((wd - weekdayOfDayNum(first) + 7) % 7); d < first + dim; d += 7) byDay.push(d)
      }
    }
    days = days ? days.filter((d) => byDay.includes(d)) : byDay
  }
  if (!days) days = startDay <= dim ? [dayNumOf(y, m0, startDay)] : []
  return [...new Set(days)].sort((a, b) => a - b)
}

interface Period {
  start: number
  candidates: number[]
}

function period(rule: Rule, startN: number, k: number): Period {
  const [sy, sm, sd] = ymdOf(startN)
  switch (rule.freq) {
    case 'DAILY': {
      const d = startN + k * rule.interval
      let ok = true
      if (rule.byDay?.length) ok = rule.byDay.some((b) => WEEKDAY_CODES.indexOf(b.day) === weekdayOfDayNum(d))
      if (ok && rule.byMonth?.length) ok = rule.byMonth.includes(ymdOf(d)[1] + 1)
      if (ok && rule.byMonthDay?.length) {
        const [y, m, day] = ymdOf(d)
        const dim = daysIn(y, m)
        ok = rule.byMonthDay.some((x) => (x > 0 ? x : dim + x + 1) === day)
      }
      return { start: d, candidates: ok ? [d] : [] }
    }
    case 'WEEKLY': {
      const wkst = WEEKDAY_CODES.indexOf(rule.wkst ?? 'MO')
      const ws = startN - ((weekdayOfDayNum(startN) - wkst + 7) % 7) + k * 7 * rule.interval
      const days = rule.byDay?.length ? rule.byDay.map((b) => WEEKDAY_CODES.indexOf(b.day)) : [weekdayOfDayNum(startN)]
      let c = [...new Set(days.map((wd) => ws + ((wd - wkst + 7) % 7)))].sort((a, b) => a - b)
      if (rule.byMonth?.length) c = c.filter((d) => rule.byMonth!.includes(ymdOf(d)[1] + 1))
      return { start: ws, candidates: setPos(c, rule.bySetPos) }
    }
    case 'MONTHLY': {
      const total = sy * 12 + sm + k * rule.interval
      const y = Math.floor(total / 12)
      const m = total % 12
      let c = daysOfMonth(y, m, rule, sd)
      if (rule.byMonth?.length && !rule.byMonth.includes(m + 1)) c = []
      return { start: dayNumOf(y, m, 1), candidates: setPos(c, rule.bySetPos) }
    }
    case 'YEARLY': {
      const y = sy + k * rule.interval
      const months = rule.byMonth?.length ? rule.byMonth.map((x) => x - 1) : [sm]
      let c: number[] = []
      for (const m of months) c.push(...daysOfMonth(y, m, rule, sd))
      c = [...new Set(c)].sort((a, b) => a - b)
      return { start: dayNumOf(y, 0, 1), candidates: setPos(c, rule.bySetPos) }
    }
  }
}

/** First period index worth looking at for `from`, so long-running rules are not walked from the start. */
function skipAhead(rule: Rule, startN: number, fromN: number): number {
  if (rule.count !== undefined || fromN <= startN) return 0
  const [sy, sm] = ymdOf(startN)
  const [fy, fm] = ymdOf(fromN)
  switch (rule.freq) {
    case 'DAILY':
      return Math.max(0, Math.floor((fromN - startN) / rule.interval) - 1)
    case 'WEEKLY':
      return Math.max(0, Math.floor((fromN - startN) / (7 * rule.interval)) - 1)
    case 'MONTHLY':
      return Math.max(0, Math.floor((fy * 12 + fm - (sy * 12 + sm)) / rule.interval) - 1)
    case 'YEARLY':
      return Math.max(0, Math.floor((fy - sy) / rule.interval) - 1)
  }
}

/**
 * Occurrence dates of a rule between `from` and `to` (inclusive), minus `exdates`.
 * COUNT counts every generated occurrence from the start, including excluded dates (as in RFC 5545).
 */
export function occurrenceDates(
  start: string,
  rule: Rule,
  from: string,
  to: string,
  exdates: readonly string[] = []
): string[] {
  const startN = dayNum(start)
  const fromN = dayNum(from)
  let toN = dayNum(to)
  if (rule.until) toN = Math.min(toN, dayNum(rule.until))
  if (toN < startN || toN < fromN) return []
  const ex = new Set(exdates)
  const out: string[] = []
  let emitted = 0
  let iterations = 0
  for (let k = skipAhead(rule, startN, fromN); iterations < MAX_ITERATIONS; k++, iterations++) {
    const p = period(rule, startN, k)
    if (p.start > toN) break
    for (const d of p.candidates) {
      if (d < startN) continue
      if (d > toN) return out
      emitted++
      if (rule.count !== undefined && emitted > rule.count) return out
      if (d >= fromN) {
        const iso = isoFromDayNum(d)
        if (!ex.has(iso)) out.push(iso)
      }
    }
  }
  return out
}

/** How many occurrences the rule generates strictly before `date` (ignoring exdates). */
export function countBefore(start: string, rule: Rule, date: string): number {
  if (dayNum(date) <= dayNum(start)) return 0
  const prev = isoFromDayNum(dayNum(date) - 1)
  return occurrenceDates(start, { ...rule, count: rule.count }, start, prev).length
}

/** Safe parse for display: a broken rule makes the event behave as non-repeating. */
export function tryParseRRule(s: string | null): Rule | null {
  if (!s) return null
  try {
    return parseRRule(s, false)
  } catch {
    return null
  }
}

function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  const at = a.event.time
  const bt = b.event.time
  if (at !== bt) {
    if (at === null) return -1
    if (bt === null) return 1
    return at < bt ? -1 : 1
  }
  return a.event.id - b.event.id
}

/** All occurrences of all events between `from` and `to` (inclusive), sorted by date, all-day first, then time. */
export function expandEvents(events: readonly CalendarEvent[], from: string, to: string): Occurrence[] {
  const out: Occurrence[] = []
  for (const event of events) {
    const rule = tryParseRRule(event.rrule)
    if (!rule) {
      if (event.date >= from && event.date <= to) out.push({ event, date: event.date, recurring: false })
      continue
    }
    for (const date of occurrenceDates(event.date, rule, from, to, event.exdates)) {
      out.push({ event, date, recurring: true })
    }
  }
  return out.sort(compareOccurrences)
}

/* ---------------- presets (the options in Google Calendar's "Repeat" menu) ---------------- */

/** Which week of the month a date falls in: n = 1..5, and whether it is the last such weekday. */
export function weekOfMonth(iso: string): { n: number; isLast: boolean; weekday: Weekday } {
  const n = dayNum(iso)
  const [y, m, d] = ymdOf(n)
  return {
    n: Math.ceil(d / 7),
    isLast: d + 7 > daysIn(y, m),
    weekday: WEEKDAY_CODES[weekdayOfDayNum(n)]
  }
}

export type PresetKey = 'daily' | 'weekly' | 'monthlyNth' | 'monthlyLast' | 'monthlyDay' | 'yearly' | 'weekdays'

/** The quick repeat options for an event starting on `date`, in menu order. */
export function presetRules(date: string): { key: PresetKey; rrule: string }[] {
  const w = weekOfMonth(date)
  const day = Number(date.slice(8, 10))
  const presets: { key: PresetKey; rrule: string }[] = [
    { key: 'daily', rrule: 'FREQ=DAILY' },
    { key: 'weekly', rrule: `FREQ=WEEKLY;BYDAY=${w.weekday}` }
  ]
  if (w.n <= 4) presets.push({ key: 'monthlyNth', rrule: `FREQ=MONTHLY;BYDAY=${w.n}${w.weekday}` })
  if (w.isLast) presets.push({ key: 'monthlyLast', rrule: `FREQ=MONTHLY;BYDAY=-1${w.weekday}` })
  presets.push(
    { key: 'monthlyDay', rrule: `FREQ=MONTHLY;BYMONTHDAY=${day}` },
    { key: 'yearly', rrule: 'FREQ=YEARLY' },
    { key: 'weekdays', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' }
  )
  return presets
}

/* ---------------- splitting a series (edit/delete "this and following") ---------------- */

/** The series rule cut to end just before `date`. Null if no occurrence would be left. */
export function ruleEndingBefore(start: string, rrule: string, date: string): string | null {
  const rule = parseRRule(rrule, false)
  const before = countBefore(start, rule, date)
  if (before === 0) return null
  if (rule.count !== undefined) return formatRRule({ ...rule, count: before })
  return formatRRule({ ...rule, until: isoFromDayNum(dayNum(date) - 1) })
}

/** The rule for a new series that continues from `date`, keeping a COUNT limit consistent. */
export function ruleContinuingFrom(start: string, rrule: string, date: string): string {
  const rule = parseRRule(rrule, false)
  if (rule.count === undefined) return formatRRule(rule)
  const remaining = Math.max(1, rule.count - countBefore(start, rule, date))
  return formatRRule({ ...rule, count: remaining })
}
