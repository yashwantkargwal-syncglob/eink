/* Runtime validation for data crossing the IPC boundary or coming from backup files. */

import { isValidISODate, isValidTime } from './date'
import { normalizeRRule } from './recurrence'
import {
  SETTING_VALUES,
  type BackupData,
  type CalendarEvent,
  type CheckinStatus,
  type EditScope,
  type EventCheckin,
  type EventCreate,
  type EventUpdate,
  type FocusMode,
  type FocusSession,
  type Note,
  type NoteCreate,
  type NoteUpdate,
  type Priority,
  type Settings,
  type SubscriptionCreate,
  type Task,
  type TaskCompletion,
  type TaskCreate,
  type TaskUpdate
} from './types'

export class ValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidationError'
  }
}

const MAX_TITLE = 500
const MAX_BODY = 1_000_000

function fail(msg: string): never {
  throw new ValidationError(msg)
}

type Obj = Record<string, unknown>

export function isObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function obj(v: unknown, what: string): Obj {
  if (!isObject(v)) fail(`${what} must be an object`)
  return v
}

function onlyKeys(o: Obj, allowed: readonly string[], what: string): void {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) fail(`${what}: unknown field "${k}"`)
  }
}

export function id(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1) fail('id must be a positive integer')
  return v
}

function title(v: unknown, what = 'title', allowEmpty = false): string {
  if (typeof v !== 'string') fail(`${what} must be a string`)
  const t = v.trim()
  if (!allowEmpty && t.length === 0) fail(`${what} must not be empty`)
  if (t.length > MAX_TITLE) fail(`${what} is too long`)
  return t
}

function text(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string') fail(`${what} must be a string`)
  if (v.length > max) fail(`${what} is too long`)
  return v
}

export function priority(v: unknown): Priority {
  if (v !== 1 && v !== 2 && v !== 3) fail('priority must be 1, 2 or 3')
  return v
}

function dateOrNull(v: unknown, what: string): string | null {
  if (v === null) return null
  if (!isValidISODate(v)) fail(`${what} must be YYYY-MM-DD or null`)
  return v
}

function date(v: unknown, what: string): string {
  if (!isValidISODate(v)) fail(`${what} must be YYYY-MM-DD`)
  return v
}

export const isoDate = date

function timeOrNull(v: unknown): string | null {
  if (v === null) return null
  if (!isValidTime(v)) fail('time must be HH:MM or null')
  return v
}

function bool(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') fail(`${what} must be a boolean`)
  return v
}

function isoTimestamp(v: unknown, what: string): string {
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) fail(`${what} must be an ISO timestamp`)
  return v
}

export function focusMode(v: unknown): FocusMode {
  if (v !== 'focus' && v !== 'short' && v !== 'long') fail('mode must be focus, short or long')
  return v
}

/* ---------- Tasks ---------- */

export function taskCreate(v: unknown): TaskCreate {
  const o = obj(v, 'task')
  onlyKeys(o, ['title', 'priority', 'due_date'], 'task')
  const out: TaskCreate = { title: title(o.title) }
  if (o.priority !== undefined) out.priority = priority(o.priority)
  if (o.due_date !== undefined) out.due_date = dateOrNull(o.due_date, 'due_date')
  return out
}

export function taskUpdate(v: unknown): TaskUpdate {
  const o = obj(v, 'task update')
  onlyKeys(o, ['title', 'done', 'priority', 'due_date'], 'task update')
  const out: TaskUpdate = {}
  if (o.title !== undefined) out.title = title(o.title)
  if (o.done !== undefined) out.done = bool(o.done, 'done')
  if (o.priority !== undefined) out.priority = priority(o.priority)
  if (o.due_date !== undefined) out.due_date = dateOrNull(o.due_date, 'due_date')
  return out
}

export function task(v: unknown): Task {
  const o = obj(v, 'task')
  return {
    id: id(o.id),
    title: title(o.title),
    done: bool(o.done, 'done'),
    priority: priority(o.priority),
    due_date: dateOrNull(o.due_date ?? null, 'due_date'),
    created_at: isoTimestamp(o.created_at, 'created_at'),
    updated_at: isoTimestamp(o.updated_at, 'updated_at')
  }
}

/* ---------- Events ---------- */

function rruleOrNull(v: unknown): string | null {
  if (v === null) return null
  if (typeof v !== 'string' || v.length > 500) fail('rrule must be a string or null')
  try {
    return normalizeRRule(v)
  } catch (e) {
    fail(`rrule is invalid: ${e instanceof Error ? e.message : String(e)}`)
  }
}

function location(v: unknown): string {
  return text(v, 'location', MAX_TITLE).trim()
}

const EVENT_FIELDS = ['date', 'time', 'end_time', 'title', 'location', 'rrule'] as const

export function eventCreate(v: unknown): EventCreate {
  const o = obj(v, 'event')
  onlyKeys(o, EVENT_FIELDS, 'event')
  const out: EventCreate = { date: date(o.date, 'date'), title: title(o.title) }
  if (o.time !== undefined) out.time = timeOrNull(o.time)
  if (o.end_time !== undefined) out.end_time = timeOrNull(o.end_time)
  if (o.location !== undefined) out.location = location(o.location)
  if (o.rrule !== undefined) out.rrule = rruleOrNull(o.rrule)
  return out
}

export function eventUpdate(v: unknown): EventUpdate {
  const o = obj(v, 'event update')
  onlyKeys(o, EVENT_FIELDS, 'event update')
  const out: EventUpdate = {}
  if (o.date !== undefined) out.date = date(o.date, 'date')
  if (o.time !== undefined) out.time = timeOrNull(o.time)
  if (o.end_time !== undefined) out.end_time = timeOrNull(o.end_time)
  if (o.title !== undefined) out.title = title(o.title)
  if (o.location !== undefined) out.location = location(o.location)
  if (o.rrule !== undefined) out.rrule = rruleOrNull(o.rrule)
  return out
}

export function editScope(v: unknown): EditScope {
  if (v !== 'this' && v !== 'following' && v !== 'all') fail('scope must be this, following or all')
  return v
}

export function event(v: unknown): CalendarEvent {
  const o = obj(v, 'event')
  const ex = o.exdates ?? []
  return {
    id: id(o.id),
    date: date(o.date, 'date'),
    time: timeOrNull(o.time ?? null),
    end_time: timeOrNull(o.end_time ?? null),
    title: title(o.title),
    location: location(o.location ?? ''),
    rrule: rruleOrNull(o.rrule ?? null),
    exdates: array(ex, (x) => date(x, 'exdate'), 'exdates', 5000),
    uid: o.uid === null || o.uid === undefined ? null : text(o.uid, 'uid', 1000),
    // Restored and imported events are always the user's own; linked calendars are re-downloaded.
    subscription_id: null,
    created_at: isoTimestamp(o.created_at, 'created_at')
  }
}

/* ---------------- linked calendars ---------------- */

/**
 * A calendar's iCal address. webcal:// (used by many calendar sites) is the same as https://.
 * Only https is accepted: the address is secret and must not travel unencrypted.
 */
export function calendarUrl(v: unknown): string {
  if (typeof v !== 'string') fail('url must be a string')
  let raw = v.trim()
  if (raw.length === 0 || raw.length > 2000) fail('url must be 1-2000 characters')
  if (/^webcals?:\/\//i.test(raw)) raw = raw.replace(/^webcals?:\/\//i, 'https://')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    fail('url is not a valid address')
  }
  if (url.protocol !== 'https:') fail('url must start with https://')
  if (url.username || url.password) fail('url must not contain a user name or password')
  return url.toString()
}

export function subscriptionCreate(v: unknown): SubscriptionCreate {
  const o = obj(v, 'subscription')
  onlyKeys(o, ['name', 'url'], 'subscription')
  const url = calendarUrl(o.url)
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 100) : ''
  return { name: name || new URL(url).hostname, url }
}

/* ---------- Notes ---------- */

export function noteCreate(v: unknown): NoteCreate {
  if (v === undefined || v === null) return {}
  const o = obj(v, 'note')
  onlyKeys(o, ['title', 'body'], 'note')
  const out: NoteCreate = {}
  if (o.title !== undefined) out.title = text(o.title, 'title', MAX_TITLE)
  if (o.body !== undefined) out.body = text(o.body, 'body', MAX_BODY)
  return out
}

export function noteUpdate(v: unknown): NoteUpdate {
  const o = obj(v, 'note update')
  onlyKeys(o, ['title', 'body'], 'note update')
  const out: NoteUpdate = {}
  if (o.title !== undefined) out.title = text(o.title, 'title', MAX_TITLE)
  if (o.body !== undefined) out.body = text(o.body, 'body', MAX_BODY)
  return out
}

export function note(v: unknown): Note {
  const o = obj(v, 'note')
  return {
    id: id(o.id),
    title: text(o.title ?? '', 'title', MAX_TITLE),
    body: text(o.body ?? '', 'body', MAX_BODY),
    updated_at: isoTimestamp(o.updated_at, 'updated_at')
  }
}

/* ---------- Focus sessions ---------- */

export function focusSession(v: unknown): FocusSession {
  const o = obj(v, 'focus session')
  return {
    id: id(o.id),
    mode: focusMode(o.mode),
    started_at: isoTimestamp(o.started_at, 'started_at'),
    ended_at: isoTimestamp(o.ended_at, 'ended_at'),
    completed: bool(o.completed, 'completed')
  }
}

/* ---------- Settings ---------- */

export function settingsPatch(v: unknown): Partial<Settings> {
  const o = obj(v, 'settings')
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(o)) {
    if (!(k in SETTING_VALUES)) fail(`unknown setting "${k}"`)
    const allowed = SETTING_VALUES[k as keyof Settings] as readonly unknown[]
    if (!allowed.includes(val)) fail(`invalid value for setting "${k}"`)
    out[k] = val
  }
  return out as Partial<Settings>
}

export function sinceIso(v: unknown): string {
  return isoTimestamp(v, 'since')
}

/* ---------- Progress ---------- */

export function checkinStatus(v: unknown): CheckinStatus | null {
  if (v === null || v === 'done' || v === 'missed') return v
  fail('status must be "done", "missed" or null')
}

export function eventCheckin(v: unknown): EventCheckin {
  const o = obj(v, 'checkin')
  const status = checkinStatus(o.status)
  if (status === null) fail('checkin status is missing')
  return {
    event_id: o.event_id === null || o.event_id === undefined ? null : id(o.event_id),
    date: date(o.date, 'date'),
    title: title(o.title, 'title', true),
    status,
    updated_at: isoTimestamp(o.updated_at, 'updated_at')
  }
}

export function taskCompletion(v: unknown): TaskCompletion {
  const o = obj(v, 'task completion')
  return {
    task_id: o.task_id === null || o.task_id === undefined ? null : id(o.task_id),
    title: title(o.title, 'title', true),
    done_at: isoTimestamp(o.done_at, 'done_at')
  }
}

export function array<T>(v: unknown, item: (x: unknown) => T, what: string, max = 100_000): T[] {
  if (!Array.isArray(v)) fail(`${what} must be an array`)
  if (v.length > max) fail(`${what} is too large`)
  return v.map(item)
}

/* ---------- Backup ---------- */

export function backup(v: unknown): BackupData {
  const o = obj(v, 'backup')
  if (o.app !== 'paperboard') fail('This file is not a Paperboard backup')
  if (o.version !== 1 && o.version !== 2 && o.version !== 3 && o.version !== 4) fail('Unsupported backup version')
  const tasks = array(o.tasks, task, 'tasks')
  return {
    app: 'paperboard',
    version: 4,
    exported_at: typeof o.exported_at === 'string' ? o.exported_at : new Date().toISOString(),
    tasks,
    events: array(o.events, event, 'events'),
    notes: array(o.notes, note, 'notes'),
    focus_sessions: array(o.focus_sessions ?? [], focusSession, 'focus_sessions'),
    settings: settingsPatch(o.settings ?? {}) as Settings,
    subscriptions: array(o.subscriptions ?? [], subscriptionCreate, 'subscriptions', 100),
    // Before version 4 there was no history: every task that is done counts as done when last changed.
    task_completions:
      o.task_completions === undefined
        ? tasks.filter((t) => t.done).map((t) => ({ task_id: t.id, title: t.title, done_at: t.updated_at }))
        : array(o.task_completions, taskCompletion, 'task_completions'),
    event_checkins: array(o.event_checkins ?? [], eventCheckin, 'event_checkins')
  }
}
