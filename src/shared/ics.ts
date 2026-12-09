/*
 * Minimal iCalendar (RFC 5545) reader and writer for VEVENTs.
 * Reads exports from Google Calendar, Outlook and Apple Calendar: all-day and timed events,
 * UTC / TZID / floating times, RRULE, EXDATE, RECURRENCE-ID overrides, LOCATION, cancelled events.
 */

import { isValidISODate, toISODate } from './date'
import { normalizeRRule, parseRRule, RRuleError } from './recurrence'
import type { CalendarEvent } from './types'

export interface ParsedIcsEvent {
  uid: string | null
  title: string
  date: string
  time: string | null
  end_time: string | null
  location: string
  rrule: string | null
  exdates: string[]
}

export interface IcsParseResult {
  events: ParsedIcsEvent[]
  skipped: number
}

interface Prop {
  name: string
  params: Record<string, string>
  value: string
}

/* ---------------- low level ---------------- */

function unfold(text: string): string[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n')
  const lines: string[] = []
  for (const line of raw) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) lines[lines.length - 1] += line.slice(1)
    else if (line.length > 0) lines.push(line)
  }
  return lines
}

function parseLine(line: string): Prop | null {
  // NAME;PARAM=VALUE;PARAM="quoted:value":content
  let i = 0
  let inQuotes = false
  for (; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inQuotes = !inQuotes
    else if (c === ':' && !inQuotes) break
  }
  if (i >= line.length) return null
  const head = line.slice(0, i)
  const value = line.slice(i + 1)
  const segs = head.match(/(?:[^;"]|"[^"]*")+/g) ?? []
  const name = (segs[0] ?? '').toUpperCase()
  const params: Record<string, string> = {}
  for (const seg of segs.slice(1)) {
    const eq = seg.indexOf('=')
    if (eq > 0) params[seg.slice(0, eq).toUpperCase()] = seg.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { name, params, value }
}

function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
}

function escapeText(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/* ---------------- time zones ---------------- */

const pad = (n: number): string => String(n).padStart(2, '0')

/** Offset (ms) of `timeZone` from UTC at the given instant, using the runtime's ICU data. */
function zoneOffset(utcMs: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
  const p: Record<string, number> = {}
  for (const part of dtf.formatToParts(new Date(utcMs))) if (part.type !== 'literal') p[part.type] = Number(part.value)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second)
  return asUtc - utcMs
}

/** Converts a wall-clock time in `timeZone` to an epoch ms. Returns null for unknown zones. */
function zonedToEpoch(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  timeZone: string
): number | null {
  try {
    const guess = Date.UTC(y, mo - 1, d, h, mi, s)
    let epoch = guess - zoneOffset(guess, timeZone)
    epoch = guess - zoneOffset(epoch, timeZone) // second pass fixes DST edges
    return epoch
  } catch {
    return null
  }
}

interface LocalDateTime {
  date: string
  time: string | null
}

/** Parses a DATE or DATE-TIME value into the local calendar date and HH:MM time of this computer. */
export function toLocal(value: string, params: Record<string, string>): LocalDateTime | null {
  const v = value.trim()
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v)
  if (!m) return null
  const [, ys, mos, ds, hs, mis, ss, z] = m
  const date = `${ys}-${mos}-${ds}`
  if (!isValidISODate(date)) return null
  if (params.VALUE === 'DATE' || hs === undefined) return { date, time: null }

  const y = Number(ys)
  const mo = Number(mos)
  const d = Number(ds)
  const h = Number(hs)
  const mi = Number(mis)
  const s = Number(ss ?? '0')

  let epoch: number | null = null
  if (z) epoch = Date.UTC(y, mo - 1, d, h, mi, s)
  else if (params.TZID) epoch = zonedToEpoch(y, mo, d, h, mi, s, params.TZID)

  if (epoch === null) return { date, time: `${pad(h)}:${pad(mi)}` } // floating or unknown zone: keep as written
  const local = new Date(epoch)
  return { date: toISODate(local), time: `${pad(local.getHours())}:${pad(local.getMinutes())}` }
}

/* ---------------- reading ---------------- */

interface RawEvent {
  props: Prop[]
}

function first(e: RawEvent, name: string): Prop | undefined {
  return e.props.find((p) => p.name === name)
}

/** Parses .ics text. Never throws on bad events; they are counted in `skipped`. */
export function parseIcs(text: string): IcsParseResult {
  const lines = unfold(text)
  if (!lines.some((l) => l.toUpperCase().startsWith('BEGIN:VCALENDAR'))) {
    throw new Error('This file is not an iCalendar (.ics) file.')
  }

  const raws: RawEvent[] = []
  let current: RawEvent | null = null
  let depth = 0 // nested components inside VEVENT (VALARM) are ignored
  for (const line of lines) {
    const upper = line.toUpperCase()
    if (upper === 'BEGIN:VEVENT') {
      current = { props: [] }
      depth = 0
      continue
    }
    if (!current) continue
    if (upper.startsWith('BEGIN:')) {
      depth++
      continue
    }
    if (upper.startsWith('END:')) {
      if (depth > 0) depth--
      else if (upper === 'END:VEVENT') {
        raws.push(current)
        current = null
      }
      continue
    }
    if (depth > 0) continue
    const p = parseLine(line)
    if (p) current.props.push(p)
  }

  const masters = new Map<string, ParsedIcsEvent>()
  const out: ParsedIcsEvent[] = []
  const overrides: { uid: string; rid: string; event: ParsedIcsEvent | null }[] = []
  let skipped = 0

  for (const raw of raws) {
    const startProp = first(raw, 'DTSTART')
    const start = startProp ? toLocal(startProp.value, startProp.params) : null
    if (!start) {
      skipped++
      continue
    }
    const uidRaw = first(raw, 'UID')?.value.trim() || null
    const cancelled = first(raw, 'STATUS')?.value.trim().toUpperCase() === 'CANCELLED'
    const ridProp = first(raw, 'RECURRENCE-ID')
    const rid = ridProp ? toLocal(ridProp.value, ridProp.params) : null

    const endProp = first(raw, 'DTEND')
    const end = endProp ? toLocal(endProp.value, endProp.params) : null
    const end_time = start.time && end?.time && end.date === start.date && end.time > start.time ? end.time : null

    let rrule: string | null = null
    const rruleProp = first(raw, 'RRULE')
    if (rruleProp && !rid) {
      try {
        // UNTIL may be a UTC date-time; the date part is close enough for whole-day occurrences.
        rrule = normalizeRRule(rruleProp.value, false)
        parseRRule(rrule)
      } catch (e) {
        if (!(e instanceof RRuleError)) throw e
        rrule = null
      }
    }

    const exdates: string[] = []
    for (const p of raw.props.filter((x) => x.name === 'EXDATE')) {
      for (const v of p.value.split(',')) {
        const l = toLocal(v, p.params)
        if (l && !exdates.includes(l.date)) exdates.push(l.date)
      }
    }

    const title = unescapeText(first(raw, 'SUMMARY')?.value ?? '').trim() || '(No title)'
    const event: ParsedIcsEvent = {
      uid: uidRaw ? (rid ? `${uidRaw}#${rid.date}` : uidRaw) : null,
      title: title.slice(0, 500),
      date: start.date,
      time: start.time,
      end_time,
      location: unescapeText(first(raw, 'LOCATION')?.value ?? '')
        .trim()
        .slice(0, 500),
      rrule,
      exdates: exdates.sort()
    }

    if (rid && uidRaw) {
      overrides.push({ uid: uidRaw, rid: rid.date, event: cancelled ? null : event })
      continue
    }
    if (cancelled) {
      skipped++
      continue
    }
    if (uidRaw && rrule) masters.set(uidRaw, event)
    out.push(event)
  }

  // A modified or cancelled single occurrence: hide it in the series and (if not cancelled) add it on its own.
  for (const o of overrides) {
    const master = masters.get(o.uid)
    if (master && !master.exdates.includes(o.rid)) master.exdates.push(o.rid)
    if (o.event) out.push(o.event)
  }

  return { events: out, skipped }
}

/* ---------------- writing ---------------- */

function fold(line: string): string {
  // Fold at 75 octets (UTF-8), as required by RFC 5545.
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const parts: string[] = []
  let cur = ''
  let size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > (parts.length === 0 ? 75 : 74)) {
      parts.push(cur)
      cur = ''
      size = 0
    }
    cur += ch
    size += n
  }
  parts.push(cur)
  return parts.join('\r\n ')
}

const compactDate = (iso: string): string => iso.replace(/-/g, '')
const compactTime = (t: string): string => `${t.replace(':', '')}00`

function nextDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return toISODate(new Date(y, m - 1, d + 1))
}

function addHour(t: string): string {
  const [h, m] = t.split(':').map(Number)
  return h >= 23 ? '23:59' : `${pad(h + 1)}:${pad(m)}`
}

/** Serialises events to .ics text. Timed events use floating (local) time, which calendars read in their own zone. */
export function serializeIcs(events: readonly CalendarEvent[], now = new Date()): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Paperboard//Paperboard Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Paperboard'
  ]
  for (const e of events) {
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${e.uid ?? `paperboard-${e.id}-${compactDate(e.created_at.slice(0, 10))}@paperboard.local`}`)
    lines.push(`DTSTAMP:${stamp}`)
    if (e.time === null) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(e.date)}`)
      lines.push(`DTEND;VALUE=DATE:${compactDate(nextDay(e.date))}`)
    } else {
      lines.push(`DTSTART:${compactDate(e.date)}T${compactTime(e.time)}`)
      lines.push(`DTEND:${compactDate(e.date)}T${compactTime(e.end_time ?? addHour(e.time))}`)
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`)
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`)
    if (e.rrule) {
      // UNTIL must match DTSTART's value type: a DATE for all-day events, a local date-time otherwise.
      const rule = e.time === null ? e.rrule : e.rrule.replace(/UNTIL=(\d{8})(?!T)/, 'UNTIL=$1T235959')
      lines.push(`RRULE:${rule}`)
      if (e.exdates.length > 0) {
        lines.push(
          e.time === null
            ? `EXDATE;VALUE=DATE:${e.exdates.map(compactDate).join(',')}`
            : `EXDATE:${e.exdates.map((d) => `${compactDate(d)}T${compactTime(e.time!)}`).join(',')}`
        )
      }
    }
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
