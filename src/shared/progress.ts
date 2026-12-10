/* Productivity numbers for the Progress page. Pure functions over ProgressData, unit-tested. */

import { addDays, parseISODate, toISODate } from './date'
import { expandEvents } from './recurrence'
import type { CalendarEvent, EventCheckin, ProgressData, WeekStart } from './types'

export type Period = 'week' | 'month'

export interface DayStats {
  date: string
  tasks: number
  events: number
  focus: number
  /** Habits ticked off. */
  habits: number
  /** tasks + events + focus sessions + habits */
  total: number
}

export interface ProgressSummary {
  days: DayStats[]
  tasksDone: number
  eventsDone: number
  eventsMissed: number
  /** eventsDone / (eventsDone + eventsMissed), or null without answers. */
  rate: number | null
  focusSessions: number
  focusMinutes: number
  habitChecks: number
  total: number
  /** Days up to today (inside the period) with at least one thing done. */
  activeDays: number
  /** Days of the period up to today. */
  elapsedDays: number
}

/** A focus session counts at most this long (a paused session's wall time can be much longer). */
const MAX_SESSION_MIN = 60

/** First and last date of the week or month containing `date`. */
export function periodRange(period: Period, date: string, weekStart: WeekStart): { from: string; to: string } {
  const d = parseISODate(date)
  if (period === 'month') {
    const first = new Date(d.getFullYear(), d.getMonth(), 1)
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0)
    return { from: toISODate(first), to: toISODate(last) }
  }
  const startDay = weekStart === 'mon' ? 1 : 0
  const back = (d.getDay() - startDay + 7) % 7
  const from = addDays(date, -back)
  return { from, to: addDays(from, 6) }
}

/** The period before or after the one starting at `from`. */
export function shiftPeriod(
  period: Period,
  from: string,
  step: -1 | 1,
  weekStart: WeekStart
): { from: string; to: string } {
  if (period === 'week') return periodRange('week', addDays(from, 7 * step), weekStart)
  const d = parseISODate(from)
  return periodRange('month', toISODate(new Date(d.getFullYear(), d.getMonth() + step, 1)), weekStart)
}

const localDate = (iso: string): string => toISODate(new Date(iso))

/** Minutes of a focus session, capped (a long pause should not count as focus). */
function sessionMinutes(s: { started_at: string; ended_at: string }): number {
  const min = (new Date(s.ended_at).getTime() - new Date(s.started_at).getTime()) / 60_000
  return Math.max(0, Math.min(MAX_SESSION_MIN, Math.round(min)))
}

export function summarize(data: ProgressData, from: string, to: string, today: string): ProgressSummary {
  const days: DayStats[] = []
  const index = new Map<string, DayStats>()
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const day = { date: d, tasks: 0, events: 0, focus: 0, habits: 0, total: 0 }
    days.push(day)
    index.set(d, day)
  }
  let eventsMissed = 0
  let focusMinutes = 0
  for (const c of data.completions) {
    const day = index.get(localDate(c.done_at))
    if (day) day.tasks++
  }
  for (const c of data.checkins) {
    const day = index.get(c.date)
    if (!day) continue
    if (c.status === 'done') day.events++
    else eventsMissed++
  }
  for (const s of data.focus) {
    if (s.mode !== 'focus' || !s.completed) continue
    const day = index.get(localDate(s.ended_at))
    if (!day) continue
    day.focus++
    focusMinutes += sessionMinutes(s)
  }
  for (const h of data.habits) {
    const day = index.get(h.date)
    if (day) day.habits++
  }
  let habitChecks = 0
  let tasksDone = 0
  let eventsDone = 0
  let focusSessions = 0
  let activeDays = 0
  let elapsedDays = 0
  for (const d of days) {
    d.total = d.tasks + d.events + d.focus + d.habits
    habitChecks += d.habits
    tasksDone += d.tasks
    eventsDone += d.events
    focusSessions += d.focus
    if (d.date <= today) {
      elapsedDays++
      if (d.total > 0) activeDays++
    }
  }
  const answered = eventsDone + eventsMissed
  return {
    days,
    tasksDone,
    eventsDone,
    eventsMissed,
    rate: answered > 0 ? eventsDone / answered : null,
    focusSessions,
    focusMinutes,
    habitChecks,
    total: tasksDone + eventsDone + focusSessions + habitChecks,
    activeDays,
    elapsedDays
  }
}

/**
 * Consecutive days with at least one thing done, ending today. A day that has not got anything
 * yet does not break the streak until it is over, so the count ends yesterday in that case.
 */
export function streak(data: ProgressData, today: string): number {
  const active = new Set<string>()
  for (const c of data.completions) active.add(localDate(c.done_at))
  for (const c of data.checkins) if (c.status === 'done') active.add(c.date)
  for (const s of data.focus) if (s.mode === 'focus' && s.completed) active.add(localDate(s.ended_at))
  for (const h of data.habits) active.add(h.date)
  let day = active.has(today) ? today : addDays(today, -1)
  let n = 0
  while (active.has(day)) {
    n++
    day = addDays(day, -1)
  }
  return n
}

export interface TaskFocus {
  /** Null for sessions of a task that was deleted before the title was kept. */
  task_id: number | null
  title: string
  minutes: number
  sessions: number
}

/** Focus time per task in the dates from..to (completed focus sessions with a task), most first. */
export function focusByTask(data: ProgressData, from: string, to: string): TaskFocus[] {
  const m = new Map<string, TaskFocus>()
  for (const s of data.focus) {
    if (s.mode !== 'focus' || !s.completed || !s.task_title) continue
    const d = localDate(s.ended_at)
    if (d < from || d > to) continue
    const key = s.task_id === null ? `t:${s.task_title}` : `i:${s.task_id}`
    const cur = m.get(key) ?? { task_id: s.task_id, title: s.task_title, minutes: 0, sessions: 0 }
    cur.minutes += sessionMinutes(s)
    cur.sessions++
    cur.title = s.task_title // the latest title
    m.set(key, cur)
  }
  return [...m.values()].sort((a, b) => b.minutes - a.minutes || (a.title < b.title ? -1 : 1))
}

/** Done in the first `days` days of the period starting at `from` (to compare like with like). */
export function totalOfFirstDays(summary: ProgressSummary, days: number): number {
  return summary.days.slice(0, days).reduce((sum, d) => sum + d.total, 0)
}

/** A change in percent, rounded; null when there is nothing to compare with. */
export function percentChange(now: number, before: number): number | null {
  if (before === 0) return null
  return Math.round(((now - before) / before) * 100)
}

/** When all-day events are announced and asked about (local time). */
export const ALL_DAY_REMIND = '08:00'
export const ALL_DAY_ASK = '18:00'
/** A timed event without an end time is treated as one hour long. */
const DEFAULT_LENGTH_MIN = 60

/** Local time on a date. */
export function atTime(date: string, hhmm: string): Date {
  const d = parseISODate(date)
  const [h, m] = hhmm.split(':').map(Number)
  d.setHours(h ?? 0, m ?? 0, 0, 0)
  return d
}

/** When an occurrence ends: its end time, else one hour after the start, else 18:00 for all-day events. */
export function occurrenceEnd(e: CalendarEvent, date: string): Date {
  if (!e.time) return atTime(date, ALL_DAY_ASK)
  if (e.end_time) return atTime(date, e.end_time)
  const start = atTime(date, e.time)
  return new Date(start.getTime() + DEFAULT_LENGTH_MIN * 60_000)
}

/** An occurrence that has ended but has no "was it completed?" answer yet. */
export interface Unanswered {
  event: CalendarEvent
  date: string
}

/**
 * Past occurrences of the last `days` days without an answer, newest first.
 * Occurrences that have not ended yet are skipped.
 */
export function unanswered(
  events: readonly CalendarEvent[],
  checkins: readonly EventCheckin[],
  now: Date,
  days: number
): Unanswered[] {
  const today = toISODate(now)
  const answered = new Set(checkins.map((c) => `${c.event_id}:${c.date}`))
  return expandEvents(events, addDays(today, -(days - 1)), today)
    .filter((o) => !answered.has(`${o.event.id}:${o.date}`))
    .map((o) => ({ event: o.event, date: o.date, end: occurrenceEnd(o.event, o.date).getTime() }))
    .filter((o) => o.end <= now.getTime())
    .sort((a, b) => b.end - a.end)
    .map(({ event, date }) => ({ event, date }))
}
