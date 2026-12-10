/* Runtime validation for data crossing the IPC boundary or coming from backup files. */

import { isValidISODate, isValidTime } from './date'
import { normalizeRRule } from './recurrence'
import {
  EXPENSE_CATEGORIES,
  EXPENSE_KINDS,
  INCOME_CATEGORIES,
  MARK_KINDS,
  SETTING_VALUES,
  type BackupData,
  type Book,
  type BookBundle,
  type BookMark,
  type BookMarkCreate,
  type BookMarkUpdate,
  type MarkPoint,
  type MarkRect,
  type MarkShape,
  type BookCreate,
  type BookStatus,
  type BookUpdate,
  type CalendarEvent,
  type Countdown,
  type CountdownCreate,
  type CountdownUpdate,
  type Expense,
  type ExpenseCategory,
  type ExpenseCreate,
  type ExpenseKind,
  type Habit,
  type HabitBundle,
  type HabitCheck,
  type JournalEntry,
  type JournalUpdate,
  type Mood,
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

function idOrNull(v: unknown, what: string): number | null {
  if (v === null || v === undefined) return null
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1) fail(`${what} must be a positive integer or null`)
  return v
}

export function taskCreate(v: unknown): TaskCreate {
  const o = obj(v, 'task')
  onlyKeys(o, ['title', 'priority', 'due_date', 'rrule', 'parent_id'], 'task')
  const out: TaskCreate = { title: title(o.title) }
  if (o.priority !== undefined) out.priority = priority(o.priority)
  if (o.due_date !== undefined) out.due_date = dateOrNull(o.due_date, 'due_date')
  if (o.rrule !== undefined) out.rrule = rruleOrNull(o.rrule)
  if (o.parent_id !== undefined) out.parent_id = idOrNull(o.parent_id, 'parent_id')
  return out
}

export function taskUpdate(v: unknown): TaskUpdate {
  const o = obj(v, 'task update')
  onlyKeys(o, ['title', 'done', 'priority', 'due_date', 'rrule'], 'task update')
  const out: TaskUpdate = {}
  if (o.title !== undefined) out.title = title(o.title)
  if (o.done !== undefined) out.done = bool(o.done, 'done')
  if (o.priority !== undefined) out.priority = priority(o.priority)
  if (o.due_date !== undefined) out.due_date = dateOrNull(o.due_date, 'due_date')
  if (o.rrule !== undefined) out.rrule = rruleOrNull(o.rrule)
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
    rrule: rruleOrNull(o.rrule ?? null),
    parent_id: idOrNull(o.parent_id, 'parent_id'),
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
  onlyKeys(o, ['title', 'body', 'pinned'], 'note update')
  const out: NoteUpdate = {}
  if (o.title !== undefined) out.title = text(o.title, 'title', MAX_TITLE)
  if (o.body !== undefined) out.body = text(o.body, 'body', MAX_BODY)
  if (o.pinned !== undefined) out.pinned = bool(o.pinned, 'pinned')
  return out
}

export function note(v: unknown): Note {
  const o = obj(v, 'note')
  return {
    id: id(o.id),
    title: text(o.title ?? '', 'title', MAX_TITLE),
    body: text(o.body ?? '', 'body', MAX_BODY),
    pinned: o.pinned === undefined ? false : bool(o.pinned, 'pinned'),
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
    completed: bool(o.completed, 'completed'),
    task_id: idOrNull(o.task_id, 'task_id'),
    task_title: o.task_title === null || o.task_title === undefined ? null : title(o.task_title, 'task_title', true)
  }
}

/* ---------- Habits ---------- */

export function habitTitle(v: unknown): string {
  return title(v, 'habit')
}

export function habit(v: unknown): Habit {
  const o = obj(v, 'habit')
  return { id: id(o.id), title: title(o.title), created_at: isoTimestamp(o.created_at, 'created_at') }
}

export function habitCheck(v: unknown): HabitCheck {
  const o = obj(v, 'habit check')
  return { habit_id: id(o.habit_id), date: date(o.date, 'date') }
}

export function habitBundle(v: unknown): HabitBundle {
  const o = obj(v, 'habit')
  return { habit: habit(o.habit), dates: array(o.dates, (x) => date(x, 'date'), 'dates', 50_000) }
}

/* ---------- Journal ---------- */

function moodOrNull(v: unknown): Mood | null {
  if (v === null) return null
  if (v !== 1 && v !== 2 && v !== 3 && v !== 4 && v !== 5) fail('mood must be 1-5 or null')
  return v
}

export function journalUpdate(v: unknown): JournalUpdate {
  const o = obj(v, 'journal entry')
  onlyKeys(o, ['mood', 'body'], 'journal entry')
  const out: JournalUpdate = {}
  if (o.mood !== undefined) out.mood = moodOrNull(o.mood)
  if (o.body !== undefined) out.body = text(o.body, 'body', MAX_BODY)
  return out
}

export function journalEntry(v: unknown): JournalEntry {
  const o = obj(v, 'journal entry')
  return {
    date: date(o.date, 'date'),
    mood: moodOrNull(o.mood ?? null),
    body: text(o.body ?? '', 'body', MAX_BODY),
    updated_at: isoTimestamp(o.updated_at, 'updated_at')
  }
}

/* ---------- Books ---------- */

const MAX_PAGES = 100_000

function pages(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > MAX_PAGES)
    fail(`${what} must be 0-${MAX_PAGES}`)
  return v
}

function bookStatus(v: unknown): BookStatus {
  if (v !== 'want' && v !== 'reading' && v !== 'done') fail('status must be want, reading or done')
  return v
}

export function bookCreate(v: unknown): BookCreate {
  const o = obj(v, 'book')
  onlyKeys(o, ['title', 'author', 'total_pages', 'status'], 'book')
  const out: BookCreate = { title: title(o.title) }
  if (o.author !== undefined) out.author = title(o.author, 'author', true)
  if (o.total_pages !== undefined) out.total_pages = pages(o.total_pages, 'total_pages')
  if (o.status !== undefined) out.status = bookStatus(o.status)
  return out
}

export function bookUpdate(v: unknown): BookUpdate {
  const o = obj(v, 'book update')
  onlyKeys(o, ['title', 'author', 'total_pages', 'current_page', 'status'], 'book update')
  const out: BookUpdate = {}
  if (o.title !== undefined) out.title = title(o.title)
  if (o.author !== undefined) out.author = title(o.author, 'author', true)
  if (o.total_pages !== undefined) out.total_pages = pages(o.total_pages, 'total_pages')
  if (o.current_page !== undefined) out.current_page = pages(o.current_page, 'current_page')
  if (o.status !== undefined) out.status = bookStatus(o.status)
  return out
}

export function book(v: unknown): Book {
  const o = obj(v, 'book')
  return {
    id: id(o.id),
    title: title(o.title),
    author: title(o.author ?? '', 'author', true),
    total_pages: pages(o.total_pages ?? 0, 'total_pages'),
    current_page: pages(o.current_page ?? 0, 'current_page'),
    status: bookStatus(o.status),
    finished_on: dateOrNull(o.finished_on ?? null, 'finished_on'),
    file_path: pdfPathOrNull(o.file_path ?? null),
    created_at: isoTimestamp(o.created_at, 'created_at'),
    updated_at: isoTimestamp(o.updated_at, 'updated_at')
  }
}

/**
 * A PDF's path, as stored with a book. Paths only ever come from main's file dialog; this check is for
 * backups and sync files, so they can only point the reader at PDF files.
 */
export function pdfPathOrNull(v: unknown): string | null {
  if (v === null) return null
  if (typeof v !== 'string' || v.length === 0 || v.length > 4096 || v.includes('\0'))
    fail('file_path must be a path or null')
  if (!/\.pdf$/i.test(v)) fail('file_path must be a PDF file')
  return v
}

export function bookBundle(v: unknown): BookBundle {
  const o = obj(v, 'book')
  const b = book(o.book)
  const marks = array(o.marks ?? [], mark, 'marks')
  if (marks.some((m) => m.book_id !== b.id)) fail('marks belong to another book')
  return { book: b, marks }
}

/* ---------- Marks in a book's PDF ---------- */

const MAX_MARK_RECTS = 500
const MAX_INK_POINTS = 5000
const MAX_MARK_TEXT = 20_000

/** A fraction of the page. A little outside 0–1 is allowed: a stroke may run past the edge. */
function fraction(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < -0.1 || v > 1.1) fail(`${what} must be a number from 0 to 1`)
  return Math.round(v * 100_000) / 100_000
}

function point(v: unknown): MarkPoint {
  if (!Array.isArray(v) || v.length !== 2) fail('a point must be [x, y]')
  return [fraction(v[0], 'x'), fraction(v[1], 'y')]
}

function rect(v: unknown): MarkRect {
  if (!Array.isArray(v) || v.length !== 4) fail('a rectangle must be [x, y, width, height]')
  const [x, y, w, h] = [fraction(v[0], 'x'), fraction(v[1], 'y'), fraction(v[2], 'width'), fraction(v[3], 'height')]
  if (w <= 0 || h <= 0) fail('a rectangle must have a size')
  return [x, y, w, h]
}

function markShape(o: Obj): MarkShape {
  if (!(MARK_KINDS as readonly unknown[]).includes(o.kind)) fail('unknown mark kind')
  if (o.kind === 'highlight') {
    if (!Array.isArray(o.rects) || o.rects.length === 0 || o.rects.length > MAX_MARK_RECTS)
      fail('a highlight needs 1 to 500 rectangles')
    return { kind: 'highlight', rects: o.rects.map(rect) }
  }
  if (o.kind === 'ink') {
    if (!Array.isArray(o.points) || o.points.length < 2 || o.points.length > MAX_INK_POINTS)
      fail('a drawing needs 2 to 5000 points')
    return { kind: 'ink', points: o.points.map(point) }
  }
  return { kind: 'note', at: point(o.at) }
}

function markPage(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_PAGES) fail('page must be a page number')
  return v
}

export function markCreate(v: unknown): BookMarkCreate {
  const o = obj(v, 'mark')
  onlyKeys(o, ['kind', 'rects', 'points', 'at', 'book_id', 'page', 'quote', 'text'], 'mark')
  const out: BookMarkCreate = { ...markShape(o), book_id: id(o.book_id), page: markPage(o.page) }
  if (o.quote !== undefined) out.quote = text(o.quote, 'quote', MAX_MARK_TEXT)
  if (o.text !== undefined) out.text = text(o.text, 'text', MAX_MARK_TEXT)
  return out
}

export function markUpdate(v: unknown): BookMarkUpdate {
  const o = obj(v, 'mark update')
  onlyKeys(o, ['text'], 'mark update')
  return { text: text(o.text, 'text', MAX_MARK_TEXT) }
}

export function mark(v: unknown): BookMark {
  const o = obj(v, 'mark')
  return {
    ...markShape(o),
    id: id(o.id),
    book_id: id(o.book_id),
    page: markPage(o.page),
    quote: text(o.quote ?? '', 'quote', MAX_MARK_TEXT),
    text: text(o.text ?? '', 'text', MAX_MARK_TEXT),
    created_at: isoTimestamp(o.created_at, 'created_at'),
    updated_at: isoTimestamp(o.updated_at, 'updated_at')
  }
}

/* ---------- Expenses ---------- */

/** Largest amount accepted, in minor units (100 crore rupees). */
const MAX_AMOUNT = 100_000_000_000

function amount(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0 || v > MAX_AMOUNT)
    fail('amount must be a positive whole number of paise/cents')
  return v
}

function expenseKind(v: unknown): ExpenseKind {
  if (v === undefined) return 'expense'
  if (!(EXPENSE_KINDS as readonly unknown[]).includes(v)) fail('kind must be expense or income')
  return v as ExpenseKind
}

function category(v: unknown, kind: ExpenseKind): ExpenseCategory {
  const list: readonly unknown[] = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  if (!list.includes(v)) fail(`unknown ${kind} category`)
  return v as ExpenseCategory
}

export function expenseCreate(v: unknown): ExpenseCreate {
  const o = obj(v, 'expense')
  onlyKeys(o, ['kind', 'date', 'amount', 'category', 'note'], 'expense')
  const kind = expenseKind(o.kind)
  const out: ExpenseCreate = {
    kind,
    date: date(o.date, 'date'),
    amount: amount(o.amount),
    category: category(o.category, kind)
  }
  if (o.note !== undefined) out.note = title(o.note, 'note', true)
  return out
}

export function expense(v: unknown): Expense {
  const o = obj(v, 'expense')
  const kind = expenseKind(o.kind)
  return {
    id: id(o.id),
    kind,
    date: date(o.date, 'date'),
    amount: amount(o.amount),
    category: category(o.category, kind),
    note: title(o.note ?? '', 'note', true),
    created_at: isoTimestamp(o.created_at, 'created_at')
  }
}

/* ---------- Countdowns ---------- */

export function countdownCreate(v: unknown): CountdownCreate {
  const o = obj(v, 'countdown')
  onlyKeys(o, ['title', 'date', 'on_clock'], 'countdown')
  const out: CountdownCreate = { title: title(o.title), date: date(o.date, 'date') }
  if (o.on_clock !== undefined) out.on_clock = bool(o.on_clock, 'on_clock')
  return out
}

export function countdownUpdate(v: unknown): CountdownUpdate {
  const o = obj(v, 'countdown update')
  onlyKeys(o, ['title', 'date', 'on_clock'], 'countdown update')
  const out: CountdownUpdate = {}
  if (o.title !== undefined) out.title = title(o.title)
  if (o.date !== undefined) out.date = date(o.date, 'date')
  if (o.on_clock !== undefined) out.on_clock = bool(o.on_clock, 'on_clock')
  return out
}

export function countdown(v: unknown): Countdown {
  const o = obj(v, 'countdown')
  return {
    id: id(o.id),
    title: title(o.title),
    date: date(o.date, 'date'),
    on_clock: bool(o.on_clock ?? true, 'on_clock'),
    created_at: isoTimestamp(o.created_at, 'created_at')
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

export function flag(v: unknown, what: string): boolean {
  return bool(v, what)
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
  if (typeof o.version !== 'number' || ![1, 2, 3, 4, 5, 6].includes(o.version)) fail('Unsupported backup version')
  const tasks = array(o.tasks, task, 'tasks')
  return {
    app: 'paperboard',
    version: 6,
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
    event_checkins: array(o.event_checkins ?? [], eventCheckin, 'event_checkins'),
    habits: array(o.habits ?? [], habit, 'habits', 10_000),
    habit_checks: array(o.habit_checks ?? [], habitCheck, 'habit_checks'),
    journal: array(o.journal ?? [], journalEntry, 'journal'),
    books: array(o.books ?? [], book, 'books'),
    expenses: array(o.expenses ?? [], expense, 'expenses'),
    countdowns: array(o.countdowns ?? [], countdown, 'countdowns'),
    book_marks: array(o.book_marks ?? [], mark, 'book_marks')
  }
}
