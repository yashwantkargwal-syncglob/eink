import type Database from 'better-sqlite3'
import {
  DEFAULT_SETTINGS,
  type BackupCounts,
  type BackupData,
  type Book,
  type BookBundle,
  type BookCreate,
  type BookMark,
  type BookMarkCreate,
  type BookMarkUpdate,
  type BookStatus,
  type BookUpdate,
  type CalendarEvent,
  type Countdown,
  type CountdownCreate,
  type CountdownUpdate,
  type Expense,
  type ExpenseCategory,
  type ExpenseCreate,
  type Habit,
  type HabitBundle,
  type HabitCheck,
  type JournalDay,
  type JournalEntry,
  type JournalUpdate,
  type MarkShape,
  type Mood,
  type CheckinStatus,
  type EditScope,
  type EventCheckin,
  type EventCreate,
  type EventRemoveResult,
  type EventUpdate,
  type FocusMode,
  type FocusSession,
  type FocusSessionCreate,
  type Note,
  type NoteCreate,
  type NoteUpdate,
  type Priority,
  type ProgressData,
  type Settings,
  type Subscription,
  type SubscriptionCreate,
  type Task,
  type TaskCompletion,
  type TaskCreate,
  type TaskUpdate
} from '@shared/types'
import { addDays, diffDays, toISODate } from '@shared/date'
import type { ParsedIcsEvent } from '@shared/ics'
import { occurrenceDates, ruleContinuingFrom, ruleEndingBefore, tryParseRRule } from '@shared/recurrence'
import { nextDueDate } from '@shared/tasks'
import { mark as validMark, settingsPatch } from '@shared/validate'

type Db = Database.Database

interface TaskRow {
  id: number
  title: string
  done: number
  priority: number
  due_date: string | null
  rrule: string | null
  parent_id: number | null
  created_at: string
  updated_at: string
}

interface NoteRow {
  id: number
  title: string
  body: string
  pinned: number
  updated_at: string
}

interface BookRow extends Omit<Book, 'status'> {
  status: string
}

interface MarkRow {
  id: number
  book_id: number
  page: number
  kind: string
  /** JSON: the shape without its kind. */
  shape: string
  quote: string
  text: string
  created_at: string
  updated_at: string
}

/** Reads a stored mark. A row that does not parse (it never should) becomes null and is skipped. */
function toMark(r: MarkRow): BookMark | null {
  try {
    const { kind, shape, ...rest } = r
    return validMark({ ...rest, ...(JSON.parse(shape) as object), kind })
  } catch {
    return null
  }
}

/** The shape part of a mark, without its kind, as stored. */
function shapeJson(m: MarkShape): string {
  if (m.kind === 'highlight') return JSON.stringify({ rects: m.rects })
  if (m.kind === 'ink') return JSON.stringify({ points: m.points })
  return JSON.stringify({ at: m.at })
}

interface ExpenseRow extends Omit<Expense, 'category' | 'kind'> {
  kind: string
  category: string
}

interface CountdownRow extends Omit<Countdown, 'on_clock'> {
  on_clock: number
}

interface JournalRow {
  date: string
  mood: number | null
  body: string
  updated_at: string
}

interface CheckinRow {
  event_id: number | null
  date: string
  title: string
  status: string
  updated_at: string
}

interface FocusRow {
  id: number
  mode: string
  started_at: string
  ended_at: string
  completed: number
  task_id: number | null
  task_title: string | null
}

const toTask = (r: TaskRow): Task => ({
  id: r.id,
  title: r.title,
  done: r.done === 1,
  priority: (r.priority >= 1 && r.priority <= 3 ? r.priority : 2) as Priority,
  due_date: r.due_date,
  rrule: r.rrule ?? null,
  parent_id: r.parent_id ?? null,
  created_at: r.created_at,
  updated_at: r.updated_at
})

const toNote = (r: NoteRow): Note => ({
  id: r.id,
  title: r.title,
  body: r.body,
  pinned: r.pinned === 1,
  updated_at: r.updated_at
})

const BOOK_STATUSES: readonly BookStatus[] = ['want', 'reading', 'done']
const toBook = (r: BookRow): Book => ({
  ...r,
  status: (BOOK_STATUSES as readonly string[]).includes(r.status) ? (r.status as BookStatus) : 'want'
})

const toExpense = (r: ExpenseRow): Expense => ({
  ...r,
  kind: r.kind === 'income' ? 'income' : 'expense',
  category: r.category as ExpenseCategory
})

const toCountdown = (r: CountdownRow): Countdown => ({ ...r, on_clock: r.on_clock === 1 })

const toMood = (m: number | null): Mood | null => (m !== null && m >= 1 && m <= 5 ? (m as Mood) : null)
const toJournal = (r: JournalRow): JournalEntry => ({ ...r, mood: toMood(r.mood) })

interface EventRow {
  id: number
  date: string
  time: string | null
  end_time: string | null
  title: string
  location: string
  rrule: string | null
  exdates: string
  uid: string | null
  subscription_id: number | null
  created_at: string
}

interface SubscriptionRow {
  id: number
  name: string
  url: string
  last_sync: string | null
  last_error: string | null
  event_count: number
  created_at: string
}

/** Thrown when something tries to change an event that comes from a linked calendar. */
export class ReadOnlyEventError extends Error {
  constructor() {
    super('This event comes from a linked calendar and is read-only.')
    this.name = 'ReadOnlyEventError'
  }
}

function parseExdates(s: string): string[] {
  try {
    const v: unknown = JSON.parse(s)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const toEvent = (r: EventRow): CalendarEvent => ({
  id: r.id,
  date: r.date,
  time: r.time,
  end_time: r.end_time,
  title: r.title,
  location: r.location ?? '',
  rrule: r.rrule,
  exdates: parseExdates(r.exdates),
  uid: r.uid,
  subscription_id: r.subscription_id ?? null,
  created_at: r.created_at
})

/** An all-day event has no end time, and an end time must be after the start. */
function cleanEvent<T extends Omit<CalendarEvent, 'id'>>(e: T): T {
  const endOk = e.time !== null && e.end_time !== null && e.end_time > e.time
  return { ...e, end_time: endOk ? e.end_time : null, exdates: e.rrule ? e.exdates : [] }
}

function addExdate(list: readonly string[], date: string): string[] {
  return [...new Set([...list, date])].sort()
}

const toCheckin = (r: CheckinRow): EventCheckin => ({
  event_id: r.event_id,
  date: r.date,
  title: r.title,
  status: (r.status === 'done' ? 'done' : 'missed') as CheckinStatus,
  updated_at: r.updated_at
})

const toFocus = (r: FocusRow): FocusSession => ({
  id: r.id,
  mode: r.mode as FocusMode,
  started_at: r.started_at,
  ended_at: r.ended_at,
  completed: r.completed === 1,
  task_id: r.task_id ?? null,
  task_title: r.task_title ?? null
})

export type Clock = () => Date

export function createRepos(db: Db, clock: Clock = () => new Date()) {
  const now = (): string => clock().toISOString()

  /* ---------------- tasks ---------------- */
  const taskStmts = {
    list: db.prepare<[], TaskRow>('SELECT * FROM tasks ORDER BY id'),
    get: db.prepare<[number], TaskRow>('SELECT * FROM tasks WHERE id = ?'),
    insert: db.prepare(
      'INSERT INTO tasks (title, done, priority, due_date, rrule, parent_id, created_at, updated_at) VALUES (@title, 0, @priority, @due_date, @rrule, @parent_id, @ts, @ts)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO tasks (id, title, done, priority, due_date, rrule, parent_id, created_at, updated_at) VALUES (@id, @title, @done, @priority, @due_date, @rrule, @parent_id, @created_at, @updated_at)'
    ),
    del: db.prepare('DELETE FROM tasks WHERE id = ?'),
    children: db.prepare<[number], TaskRow>('SELECT * FROM tasks WHERE parent_id = ? ORDER BY id'),
    // Done tasks, plus the subtasks of done tasks (they go with their parent).
    doneList: db.prepare<[], TaskRow>(
      'SELECT * FROM tasks WHERE done = 1 OR parent_id IN (SELECT id FROM tasks WHERE done = 1) ORDER BY parent_id IS NOT NULL, id'
    ),
    resetChildren: db.prepare('UPDATE tasks SET done = 0, updated_at = ? WHERE parent_id = ? AND done = 1')
  }

  // Ticking a task off is logged in task_completions. Deleting the task keeps the log row (a trigger
  // sets its task_id to NULL), so Progress still counts tasks that were cleared away.
  const logStmts = {
    add: db.prepare('INSERT INTO task_completions (task_id, title, done_at) VALUES (?, ?, ?)'),
    delForTask: db.prepare('DELETE FROM task_completions WHERE task_id = ?'),
    hasForTask: db.prepare<[number], { n: number }>('SELECT COUNT(*) AS n FROM task_completions WHERE task_id = ?'),
    reattach: db.prepare(
      'UPDATE task_completions SET task_id = @id WHERE id = (SELECT MAX(id) FROM task_completions WHERE task_id IS NULL AND title = @title)'
    ),
    between: db.prepare<[string, string], TaskCompletion>(
      'SELECT task_id, title, done_at FROM task_completions WHERE done_at >= ? AND done_at < ? ORDER BY done_at'
    ),
    all: db.prepare<[], TaskCompletion>('SELECT task_id, title, done_at FROM task_completions ORDER BY id'),
    delLatestForTask: db.prepare(
      'DELETE FROM task_completions WHERE id = (SELECT MAX(id) FROM task_completions WHERE task_id = ?)'
    )
  }

  const insertTaskRow = (t: Task): void => {
    taskStmts.insertWithId.run({ ...t, done: t.done ? 1 : 0 })
  }

  const tasks = {
    list(): Task[] {
      return taskStmts.list.all().map(toTask)
    },
    get(id: number): Task | null {
      const r = taskStmts.get.get(id)
      return r ? toTask(r) : null
    },
    children(id: number): Task[] {
      return taskStmts.children.all(id).map(toTask)
    },
    create(input: TaskCreate): Task {
      let parentId = input.parent_id ?? null
      if (parentId !== null) {
        const parent = tasks.get(parentId)
        if (!parent) throw new Error(`Task ${parentId} not found`)
        // One level only: a subtask of a subtask goes to the top task.
        if (parent.parent_id !== null) parentId = parent.parent_id
      }
      const info = taskStmts.insert.run({
        title: input.title,
        priority: input.priority ?? 2,
        due_date: input.due_date ?? null,
        // A subtask does not repeat on its own: it is reset when its parent repeats.
        rrule: parentId === null ? (input.rrule ?? null) : null,
        parent_id: parentId,
        ts: now()
      })
      return tasks.get(Number(info.lastInsertRowid))!
    },
    /**
     * Changes a task. Ticking off a repeating task logs the completion and moves it to its next date
     * (still open, with its subtasks unticked) instead of marking it done.
     */
    update: db.transaction((id: number, patch: TaskUpdate): Task => {
      const cur = tasks.get(id)
      if (!cur) throw new Error(`Task ${id} not found`)
      const ts = now()
      const next: Task = { ...cur, ...patch, updated_at: ts }
      if (next.parent_id !== null) next.rrule = null
      if (!cur.done && next.done && next.rrule) {
        const due = nextDueDate(next, toISODate(clock()))
        if (due) {
          logStmts.add.run(id, next.title, ts)
          const moved: Task = { ...next, done: false, due_date: due }
          insertTaskRow(moved)
          taskStmts.resetChildren.run(ts, id)
          return moved
        }
      }
      insertTaskRow(next)
      if (!cur.done && next.done) logStmts.add.run(id, next.title, next.updated_at)
      else if (cur.done && !next.done) logStmts.delForTask.run(id)
      return next
    }),
    /** Deletes a task with its subtasks. Returns what was removed, parent first. */
    remove: db.transaction((id: number): Task[] => {
      const cur = tasks.get(id)
      if (!cur) return []
      const removed = [cur, ...tasks.children(id)]
      for (const t of removed) taskStmts.del.run(t.id)
      return removed
    }),
    /** Undo of ticking a repeating task: the task (and its subtasks) as they were, minus that completion. */
    undoRepeat: db.transaction((before: Task[]): Task[] => {
      const [first] = before
      if (first) logStmts.delLatestForTask.run(first.id)
      for (const t of before) insertTaskRow(t)
      return before.map((t) => tasks.get(t.id)!)
    }),
    /** Undo of a delete: puts tasks back and re-links their completion to the log. */
    restore: db.transaction((list: Task[]): Task[] => {
      for (const t of list) {
        insertTaskRow(t)
        if (!t.done || logStmts.hasForTask.get(t.id)!.n > 0) continue
        if (logStmts.reattach.run({ id: t.id, title: t.title }).changes === 0)
          logStmts.add.run(t.id, t.title, t.updated_at)
      }
      return list.map((t) => tasks.get(t.id)!)
    }),
    clearCompleted: db.transaction((): Task[] => {
      const removed = taskStmts.doneList.all().map(toTask)
      for (const t of removed) taskStmts.del.run(t.id)
      return removed
    })
  }

  /* ---------------- events ---------------- */
  const EVENT_COLS = 'id, date, time, end_time, title, location, rrule, exdates, uid, subscription_id, created_at'
  const evStmts = {
    list: db.prepare<[], EventRow>(`SELECT ${EVENT_COLS} FROM events ORDER BY date, time IS NOT NULL, time, id`),
    get: db.prepare<[number], EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE id = ?`),
    byUid: db.prepare<[string], EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE uid = ? AND subscription_id IS NULL`),
    bySubscription: db.prepare<[number], EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE subscription_id = ?`),
    insert: db.prepare(
      'INSERT INTO events (date, time, end_time, title, location, rrule, exdates, uid, subscription_id, created_at) VALUES (@date, @time, @end_time, @title, @location, @rrule, @exdates, @uid, @subscription_id, @created_at)'
    ),
    insertWithId: db.prepare(
      `INSERT OR REPLACE INTO events (${EVENT_COLS}) VALUES (@id, @date, @time, @end_time, @title, @location, @rrule, @exdates, @uid, @subscription_id, @created_at)`
    ),
    del: db.prepare('DELETE FROM events WHERE id = ?')
  }

  const writeEvent = (e: CalendarEvent): void => {
    evStmts.insertWithId.run({ ...e, exdates: JSON.stringify(e.exdates) })
  }

  const insertEvent = (e: Omit<CalendarEvent, 'id'> & { id?: number }): CalendarEvent => {
    const { id: _id, ...row } = e
    const info = evStmts.insert.run({ ...row, exdates: JSON.stringify(row.exdates) })
    return events.get(Number(info.lastInsertRowid))!
  }

  /** True if a repeating event still produces at least one occurrence. */
  const hasOccurrences = (e: CalendarEvent): boolean => {
    const rule = tryParseRRule(e.rrule)
    if (!rule) return true
    if (rule.count === undefined && rule.until === undefined) return true
    return occurrenceDates(e.date, rule, e.date, rule.until ?? '9999-12-31', e.exdates).length > 0
  }

  /** The event, if it exists and is the user's own (not from a linked calendar). */
  const ownEvent = (id: number): CalendarEvent | null => {
    const cur = events.get(id)
    if (cur && cur.subscription_id !== null) throw new ReadOnlyEventError()
    return cur
  }

  const events = {
    /** All events, including the ones from linked calendars. */
    list(): CalendarEvent[] {
      return evStmts.list.all().map(toEvent)
    },
    /** Only the user's own events (for backups and .ics export). */
    ownList(): CalendarEvent[] {
      return events.list().filter((e) => e.subscription_id === null)
    },
    get(id: number): CalendarEvent | null {
      const r = evStmts.get.get(id)
      return r ? toEvent(r) : null
    },
    create(input: EventCreate, uid: string | null = null): CalendarEvent {
      return insertEvent(
        cleanEvent({
          date: input.date,
          time: input.time ?? null,
          end_time: input.time ? (input.end_time ?? null) : null,
          title: input.title,
          location: input.location ?? '',
          rrule: input.rrule ?? null,
          exdates: [],
          uid,
          subscription_id: null,
          created_at: now()
        })
      )
    },
    update(id: number, patch: EventUpdate): CalendarEvent {
      const cur = ownEvent(id)
      if (!cur) throw new Error(`Event ${id} not found`)
      const next = cleanEvent({ ...cur, ...patch })
      writeEvent(next)
      return next
    },

    /**
     * Edits one occurrence of an event, like Google Calendar:
     * "this" detaches a single occurrence, "following" splits the series, "all" changes the whole series.
     * Returns the full event list afterwards.
     */
    updateOccurrence: db.transaction(
      (id: number, occ: string, scope: EditScope, patch: EventUpdate): CalendarEvent[] => {
        const cur = ownEvent(id)
        if (!cur) throw new Error(`Event ${id} not found`)

        if (!cur.rrule) {
          writeEvent(cleanEvent({ ...cur, ...patch }))
          return events.list()
        }

        if (scope === 'all' || (scope === 'following' && occ === cur.date)) {
          // Moving one occurrence of the series moves the whole series by the same number of days.
          const date = patch.date && patch.date !== occ ? addDays(cur.date, diffDays(occ, patch.date)) : cur.date
          writeEvent(cleanEvent({ ...cur, ...patch, date }))
          return events.list()
        }

        if (scope === 'this') {
          writeEvent({ ...cur, exdates: addExdate(cur.exdates, occ) })
          const { rrule: _ignored, ...single } = patch
          const moved = insertEvent(
            cleanEvent({
              ...cur,
              ...single,
              date: patch.date ?? occ,
              rrule: null,
              exdates: [],
              uid: null,
              created_at: now()
            })
          )
          // The answer to "was it completed?" follows the occurrence to its new event.
          ckStmts.move.run({ from: cur.id, to: moved.id, date: occ, newDate: moved.date })
          if (!hasOccurrences({ ...cur, exdates: addExdate(cur.exdates, occ) })) evStmts.del.run(cur.id)
          return events.list()
        }

        // "following": end the old series the day before, start a new series from this occurrence.
        const ending = ruleEndingBefore(cur.date, cur.rrule, occ)
        const continuing = patch.rrule !== undefined ? patch.rrule : ruleContinuingFrom(cur.date, cur.rrule, occ)
        const startDate = patch.date ?? occ
        const created = insertEvent(
          cleanEvent({
            ...cur,
            ...patch,
            date: startDate,
            rrule: continuing,
            exdates: startDate === occ ? cur.exdates.filter((d) => d >= occ) : [],
            uid: null,
            created_at: now()
          })
        )
        // Answers for this and later occurrences move to the new series (shifted if it moved).
        const shift = diffDays(occ, startDate)
        for (const c of ckStmts.forEventFrom.all(cur.id, occ)) {
          ckStmts.move.run({ from: cur.id, to: created.id, date: c.date, newDate: addDays(c.date, shift) })
        }
        if (ending === null) evStmts.del.run(cur.id)
        else writeEvent({ ...cur, rrule: ending, exdates: cur.exdates.filter((d) => d < occ) })
        return events.list()
      }
    ),

    remove(id: number): CalendarEvent | null {
      const cur = ownEvent(id)
      if (cur) evStmts.del.run(id)
      return cur
    },

    /** Deletes one occurrence, this and following, or the whole series. `before` is kept for Undo. */
    removeOccurrence: db.transaction((id: number, occ: string, scope: EditScope): EventRemoveResult => {
      const cur = ownEvent(id)
      if (!cur) return { before: null, events: events.list() }
      if (!cur.rrule || scope === 'all' || (scope === 'following' && occ === cur.date)) {
        evStmts.del.run(id)
      } else if (scope === 'this') {
        const next = { ...cur, exdates: addExdate(cur.exdates, occ) }
        if (hasOccurrences(next)) writeEvent(next)
        else evStmts.del.run(id)
      } else {
        const ending = ruleEndingBefore(cur.date, cur.rrule, occ)
        if (ending === null) evStmts.del.run(id)
        else writeEvent({ ...cur, rrule: ending, exdates: cur.exdates.filter((d) => d < occ) })
      }
      return { before: cur, events: events.list() }
    }),

    restore: db.transaction((list: CalendarEvent[]): CalendarEvent[] => {
      for (const e of list) {
        ownEvent(e.id) // never overwrite a linked calendar's event
        writeEvent({ ...e, subscription_id: null })
        ckStmts.reattach.run({ id: e.id, title: e.title })
      }
      return list.map((e) => events.get(e.id)!)
    }),

    /** Adds or updates events read from an .ics file. Events with a known UID are updated, not duplicated. */
    importMany: db.transaction((list: ParsedIcsEvent[]): { added: number; updated: number } => {
      let added = 0
      let updated = 0
      for (const p of list) {
        const fields = {
          date: p.date,
          time: p.time,
          end_time: p.time ? p.end_time : null,
          title: p.title,
          location: p.location,
          rrule: p.rrule,
          exdates: p.exdates
        }
        const existing = p.uid ? evStmts.byUid.get(p.uid) : undefined
        if (existing) {
          writeEvent({ ...toEvent(existing), ...fields })
          updated++
        } else {
          insertEvent({ ...fields, uid: p.uid, subscription_id: null, created_at: now() })
          added++
        }
      }
      return { added, updated }
    })
  }

  /* ---------------- check-ins ("was it completed?") ---------------- */
  // Deleting an event keeps its answers (a trigger sets event_id to NULL), so Progress stays right.
  const ckStmts = {
    since: db.prepare<[string], CheckinRow>(
      'SELECT event_id, date, title, status, updated_at FROM event_checkins WHERE date >= ? ORDER BY date, id'
    ),
    between: db.prepare<[string, string], CheckinRow>(
      'SELECT event_id, date, title, status, updated_at FROM event_checkins WHERE date >= ? AND date <= ? ORDER BY date, id'
    ),
    all: db.prepare<[], CheckinRow>('SELECT event_id, date, title, status, updated_at FROM event_checkins ORDER BY id'),
    get: db.prepare<[number, string], CheckinRow>(
      'SELECT event_id, date, title, status, updated_at FROM event_checkins WHERE event_id = ? AND date = ?'
    ),
    upsert: db.prepare(
      `INSERT INTO event_checkins (event_id, date, title, status, updated_at) VALUES (@event_id, @date, @title, @status, @updated_at)
       ON CONFLICT(event_id, date) WHERE event_id IS NOT NULL
       DO UPDATE SET title = excluded.title, status = excluded.status, updated_at = excluded.updated_at`
    ),
    insertRaw: db.prepare(
      'INSERT OR IGNORE INTO event_checkins (event_id, date, title, status, updated_at) VALUES (@event_id, @date, @title, @status, @updated_at)'
    ),
    del: db.prepare('DELETE FROM event_checkins WHERE event_id = ? AND date = ?'),
    forEventFrom: db.prepare<[number, string], CheckinRow>(
      'SELECT event_id, date, title, status, updated_at FROM event_checkins WHERE event_id = ? AND date >= ? ORDER BY date DESC'
    ),
    move: db.prepare(
      'UPDATE OR REPLACE event_checkins SET event_id = @to, date = @newDate WHERE event_id = @from AND date = @date'
    ),
    reattach: db.prepare('UPDATE OR IGNORE event_checkins SET event_id = @id WHERE event_id IS NULL AND title = @title')
  }

  const checkins = {
    list(sinceDate: string): EventCheckin[] {
      return ckStmts.since.all(sinceDate).map(toCheckin)
    },
    get(eventId: number, date: string): EventCheckin | null {
      const r = ckStmts.get.get(eventId, date)
      return r ? toCheckin(r) : null
    },
    /**
     * Answers "was it completed?" for one occurrence; null clears the answer. Works for linked
     * (read-only) events too: the answer is the user's own data, not part of the event.
     */
    set(eventId: number, date: string, status: CheckinStatus | null): EventCheckin | null {
      const ev = events.get(eventId)
      if (!ev) throw new Error(`Event ${eventId} not found`)
      const rule = tryParseRRule(ev.rrule)
      const occurs = rule ? occurrenceDates(ev.date, rule, date, date, ev.exdates).length > 0 : ev.date === date
      if (!occurs) throw new Error(`Event ${eventId} has no occurrence on ${date}`)
      if (status === null) {
        ckStmts.del.run(eventId, date)
        return null
      }
      ckStmts.upsert.run({ event_id: eventId, date, title: ev.title, status, updated_at: now() })
      return checkins.get(eventId, date)
    }
  }

  /* ---------------- linked calendars ---------------- */
  const subStmts = {
    list: db.prepare<[], SubscriptionRow>(
      'SELECT s.*, (SELECT COUNT(*) FROM events e WHERE e.subscription_id = s.id) AS event_count FROM subscriptions s ORDER BY s.id'
    ),
    get: db.prepare<[number], SubscriptionRow>(
      'SELECT s.*, (SELECT COUNT(*) FROM events e WHERE e.subscription_id = s.id) AS event_count FROM subscriptions s WHERE s.id = ?'
    ),
    byUrl: db.prepare<[string], { id: number }>('SELECT id FROM subscriptions WHERE url = ?'),
    insert: db.prepare('INSERT INTO subscriptions (name, url, created_at) VALUES (?, ?, ?)'),
    synced: db.prepare('UPDATE subscriptions SET last_sync = ?, last_error = NULL WHERE id = ?'),
    failed: db.prepare('UPDATE subscriptions SET last_error = ? WHERE id = ?'),
    del: db.prepare('DELETE FROM subscriptions WHERE id = ?'),
    delEvents: db.prepare('DELETE FROM events WHERE subscription_id = ?')
  }

  const subscriptions = {
    list(): Subscription[] {
      return subStmts.list.all()
    },
    get(id: number): Subscription | null {
      return subStmts.get.get(id) ?? null
    },
    hasUrl(url: string): boolean {
      return subStmts.byUrl.get(url) !== undefined
    },
    add(input: SubscriptionCreate): Subscription {
      const info = subStmts.insert.run(input.name, input.url, now())
      return subscriptions.get(Number(info.lastInsertRowid))!
    },
    remove: db.transaction((id: number): void => {
      subStmts.delEvents.run(id)
      subStmts.del.run(id)
    }),
    markFailed(id: number, message: string): void {
      subStmts.failed.run(message.slice(0, 500), id)
    },

    /**
     * Makes the linked calendar's events match a fresh download: events are matched by UID and
     * updated in place (so their ids stay stable), new ones are added and missing ones removed.
     */
    replaceEvents: db.transaction(
      (id: number, list: ParsedIcsEvent[]): { added: number; updated: number; removed: number } => {
        const existing = new Map<string, CalendarEvent>()
        for (const r of evStmts.bySubscription.all(id)) {
          const e = toEvent(r)
          if (e.uid) existing.set(e.uid, e)
          else evStmts.del.run(e.id) // without a UID an event can't be matched; it is re-added below
        }
        // Last one wins if a file repeats a UID.
        const incoming = new Map<string, ParsedIcsEvent>()
        const noUid: ParsedIcsEvent[] = []
        for (const p of list) {
          if (p.uid) incoming.set(p.uid, p)
          else noUid.push(p)
        }
        let added = 0
        let updated = 0
        const ts = now()
        const fields = (p: ParsedIcsEvent) =>
          cleanEvent({
            date: p.date,
            time: p.time,
            end_time: p.time ? p.end_time : null,
            title: p.title,
            location: p.location,
            rrule: p.rrule,
            exdates: p.exdates,
            uid: p.uid,
            subscription_id: id,
            created_at: ts
          })
        for (const [uid, p] of incoming) {
          const cur = existing.get(uid)
          if (cur) {
            writeEvent({ ...fields(p), id: cur.id, created_at: cur.created_at })
            existing.delete(uid)
            updated++
          } else {
            insertEvent(fields(p))
            added++
          }
        }
        for (const p of noUid) {
          insertEvent(fields(p))
          added++
        }
        for (const gone of existing.values()) evStmts.del.run(gone.id)
        subStmts.synced.run(ts, id)
        return { added, updated, removed: existing.size }
      }
    )
  }

  /* ---------------- notes ---------------- */
  const noteStmts = {
    list: db.prepare<[], NoteRow>('SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC, id DESC'),
    get: db.prepare<[number], NoteRow>('SELECT * FROM notes WHERE id = ?'),
    insert: db.prepare('INSERT INTO notes (title, body, pinned, updated_at) VALUES (@title, @body, 0, @ts)'),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO notes (id, title, body, pinned, updated_at) VALUES (@id, @title, @body, @pinned, @updated_at)'
    ),
    del: db.prepare('DELETE FROM notes WHERE id = ?')
  }

  const writeNote = (n: Note): void => {
    noteStmts.insertWithId.run({ ...n, pinned: n.pinned ? 1 : 0 })
  }

  const notes = {
    list(): Note[] {
      return noteStmts.list.all().map(toNote)
    },
    get(id: number): Note | null {
      const r = noteStmts.get.get(id)
      return r ? toNote(r) : null
    },
    create(input: NoteCreate = {}): Note {
      const info = noteStmts.insert.run({ title: input.title ?? '', body: input.body ?? '', ts: now() })
      return notes.get(Number(info.lastInsertRowid))!
    },
    update(id: number, patch: NoteUpdate): Note {
      const cur = notes.get(id)
      if (!cur) throw new Error(`Note ${id} not found`)
      // Pinning is not an edit: "last edited" only changes with the title or the text.
      const edited = patch.title !== undefined || patch.body !== undefined
      const next: Note = { ...cur, ...patch, updated_at: edited ? now() : cur.updated_at }
      writeNote(next)
      return next
    },
    remove(id: number): Note | null {
      const cur = notes.get(id)
      if (cur) noteStmts.del.run(id)
      return cur
    },
    restore: db.transaction((list: Note[]): Note[] => {
      for (const n of list) writeNote(n)
      return list.map((n) => notes.get(n.id)!)
    })
  }

  /* ---------------- focus sessions ---------------- */
  const focusStmts = {
    since: db.prepare<[string], FocusRow>('SELECT * FROM focus_sessions WHERE ended_at >= ? ORDER BY ended_at'),
    all: db.prepare<[], FocusRow>('SELECT * FROM focus_sessions ORDER BY id'),
    insert: db.prepare(
      'INSERT INTO focus_sessions (mode, started_at, ended_at, completed, task_id, task_title) VALUES (@mode, @started_at, @ended_at, @completed, @task_id, @task_title)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO focus_sessions (id, mode, started_at, ended_at, completed, task_id, task_title) VALUES (@id, @mode, @started_at, @ended_at, @completed, @task_id, @task_title)'
    ),
    get: db.prepare<[number], FocusRow>('SELECT * FROM focus_sessions WHERE id = ?')
  }

  const focus = {
    list(sinceIso: string): FocusSession[] {
      return focusStmts.since.all(sinceIso).map(toFocus)
    },
    all(): FocusSession[] {
      return focusStmts.all.all().map(toFocus)
    },
    add(s: FocusSessionCreate): FocusSession {
      const info = focusStmts.insert.run({ ...s, completed: s.completed ? 1 : 0 })
      return toFocus(focusStmts.get.get(Number(info.lastInsertRowid))!)
    }
  }

  /* ---------------- habits ---------------- */
  const habitStmts = {
    list: db.prepare<[], Habit>('SELECT * FROM habits ORDER BY id'),
    get: db.prepare<[number], Habit>('SELECT * FROM habits WHERE id = ?'),
    insert: db.prepare('INSERT INTO habits (title, created_at) VALUES (?, ?)'),
    insertWithId: db.prepare('INSERT OR REPLACE INTO habits (id, title, created_at) VALUES (@id, @title, @created_at)'),
    rename: db.prepare('UPDATE habits SET title = ? WHERE id = ?'),
    del: db.prepare('DELETE FROM habits WHERE id = ?'),
    checksSince: db.prepare<[string], HabitCheck>(
      'SELECT habit_id, date FROM habit_checks WHERE date >= ? ORDER BY date, habit_id'
    ),
    checksBetween: db.prepare<[string, string], HabitCheck>(
      'SELECT habit_id, date FROM habit_checks WHERE date >= ? AND date <= ? ORDER BY date, habit_id'
    ),
    checksAll: db.prepare<[], HabitCheck>('SELECT habit_id, date FROM habit_checks ORDER BY habit_id, date'),
    datesOf: db.prepare<[number], { date: string }>('SELECT date FROM habit_checks WHERE habit_id = ? ORDER BY date'),
    check: db.prepare('INSERT OR IGNORE INTO habit_checks (habit_id, date) VALUES (?, ?)'),
    uncheck: db.prepare('DELETE FROM habit_checks WHERE habit_id = ? AND date = ?'),
    delChecks: db.prepare('DELETE FROM habit_checks WHERE habit_id = ?')
  }

  const habits = {
    list(): Habit[] {
      return habitStmts.list.all()
    },
    create(title: string): Habit {
      const info = habitStmts.insert.run(title, now())
      return habitStmts.get.get(Number(info.lastInsertRowid))!
    },
    rename(id: number, title: string): Habit {
      if (habitStmts.rename.run(title, id).changes === 0) throw new Error(`Habit ${id} not found`)
      return habitStmts.get.get(id)!
    },
    /** Deletes a habit and its ticks. Returns both, for Undo. */
    remove: db.transaction((id: number): HabitBundle | null => {
      const habit = habitStmts.get.get(id)
      if (!habit) return null
      const dates = habitStmts.datesOf.all(id).map((r) => r.date)
      habitStmts.delChecks.run(id)
      habitStmts.del.run(id)
      return { habit, dates }
    }),
    restore: db.transaction((b: HabitBundle): Habit => {
      habitStmts.insertWithId.run(b.habit)
      for (const d of b.dates) habitStmts.check.run(b.habit.id, d)
      return habitStmts.get.get(b.habit.id)!
    }),
    checks(sinceDate: string): HabitCheck[] {
      return habitStmts.checksSince.all(sinceDate)
    },
    set(id: number, date: string, done: boolean): void {
      if (!habitStmts.get.get(id)) throw new Error(`Habit ${id} not found`)
      if (done) habitStmts.check.run(id, date)
      else habitStmts.uncheck.run(id, date)
    }
  }

  /* ---------------- journal ---------------- */
  const journalStmts = {
    get: db.prepare<[string], JournalRow>('SELECT * FROM journal WHERE date = ?'),
    days: db.prepare<[], JournalDay>('SELECT date, mood FROM journal ORDER BY date'),
    all: db.prepare<[], JournalRow>('SELECT * FROM journal ORDER BY date'),
    put: db.prepare(
      'INSERT OR REPLACE INTO journal (date, mood, body, updated_at) VALUES (@date, @mood, @body, @updated_at)'
    ),
    del: db.prepare('DELETE FROM journal WHERE date = ?')
  }

  const journal = {
    get(date: string): JournalEntry | null {
      const r = journalStmts.get.get(date)
      return r ? toJournal(r) : null
    },
    days(): JournalDay[] {
      return journalStmts.days.all().map((d) => ({ date: d.date, mood: toMood(d.mood) }))
    },
    /** Saves the entry for a day. An entry with no mood and no text is removed. */
    save(date: string, patch: JournalUpdate): JournalEntry | null {
      const cur = journal.get(date) ?? { date, mood: null, body: '', updated_at: now() }
      const next: JournalEntry = { ...cur, ...patch, updated_at: now() }
      if (next.mood === null && next.body.trim() === '') {
        journalStmts.del.run(date)
        return null
      }
      journalStmts.put.run(next)
      return next
    }
  }

  /* ---------------- reading list ---------------- */
  const bookStmts = {
    list: db.prepare<[], BookRow>('SELECT * FROM books ORDER BY updated_at DESC, id DESC'),
    get: db.prepare<[number], BookRow>('SELECT * FROM books WHERE id = ?'),
    insert: db.prepare(
      'INSERT INTO books (title, author, total_pages, current_page, status, finished_on, file_path, created_at, updated_at) VALUES (@title, @author, @total_pages, 0, @status, NULL, @file_path, @ts, @ts)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO books (id, title, author, total_pages, current_page, status, finished_on, file_path, created_at, updated_at) VALUES (@id, @title, @author, @total_pages, @current_page, @status, @finished_on, @file_path, @created_at, @updated_at)'
    ),
    setFile: db.prepare('UPDATE books SET file_path = ?, updated_at = ? WHERE id = ?'),
    del: db.prepare('DELETE FROM books WHERE id = ?')
  }

  const markStmts = {
    byBook: db.prepare<[number], MarkRow>('SELECT * FROM book_marks WHERE book_id = ? ORDER BY page, id'),
    all: db.prepare<[], MarkRow>('SELECT * FROM book_marks ORDER BY book_id, page, id'),
    get: db.prepare<[number], MarkRow>('SELECT * FROM book_marks WHERE id = ?'),
    insert: db.prepare(
      'INSERT INTO book_marks (book_id, page, kind, shape, quote, text, created_at, updated_at) VALUES (@book_id, @page, @kind, @shape, @quote, @text, @ts, @ts)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO book_marks (id, book_id, page, kind, shape, quote, text, created_at, updated_at) VALUES (@id, @book_id, @page, @kind, @shape, @quote, @text, @created_at, @updated_at)'
    ),
    setText: db.prepare('UPDATE book_marks SET text = ?, updated_at = ? WHERE id = ?'),
    del: db.prepare('DELETE FROM book_marks WHERE id = ?'),
    delByBook: db.prepare('DELETE FROM book_marks WHERE book_id = ?')
  }

  const writeMark = (m: BookMark): void => {
    markStmts.insertWithId.run({
      id: m.id,
      book_id: m.book_id,
      page: m.page,
      kind: m.kind,
      shape: shapeJson(m),
      quote: m.quote,
      text: m.text,
      created_at: m.created_at,
      updated_at: m.updated_at
    })
  }

  const marks = {
    list(bookId: number): BookMark[] {
      return markStmts.byBook.all(bookId).flatMap((r) => toMark(r) ?? [])
    },
    get(id: number): BookMark | null {
      const r = markStmts.get.get(id)
      return r ? toMark(r) : null
    },
    create(input: BookMarkCreate): BookMark {
      if (!bookStmts.get.get(input.book_id)) throw new Error(`Book ${input.book_id} not found`)
      const info = markStmts.insert.run({
        book_id: input.book_id,
        page: input.page,
        kind: input.kind,
        shape: shapeJson(input),
        quote: input.quote ?? '',
        text: input.text ?? '',
        ts: now()
      })
      return marks.get(Number(info.lastInsertRowid))!
    },
    update(id: number, patch: BookMarkUpdate): BookMark {
      if (!markStmts.get.get(id)) throw new Error(`Mark ${id} not found`)
      markStmts.setText.run(patch.text, now(), id)
      return marks.get(id)!
    },
    remove(id: number): BookMark | null {
      const cur = marks.get(id)
      if (cur) markStmts.del.run(id)
      return cur
    },
    restore: db.transaction((list: BookMark[]): BookMark[] => {
      for (const m of list) if (bookStmts.get.get(m.book_id)) writeMark(m)
      return list.flatMap((m) => marks.get(m.id) ?? [])
    })
  }

  const books = {
    list(): Book[] {
      return bookStmts.list.all().map(toBook)
    },
    get(id: number): Book | null {
      const r = bookStmts.get.get(id)
      return r ? toBook(r) : null
    },
    create(input: BookCreate): Book {
      const info = bookStmts.insert.run({
        title: input.title,
        author: input.author ?? '',
        total_pages: input.total_pages ?? 0,
        status: input.status ?? 'reading',
        file_path: null,
        ts: now()
      })
      return books.get(Number(info.lastInsertRowid))!
    },
    /** Adds a book for a PDF chosen in main's file dialog. */
    createFromFile(title: string, filePath: string): Book {
      const info = bookStmts.insert.run({
        title,
        author: '',
        total_pages: 0,
        status: 'reading',
        file_path: filePath,
        ts: now()
      })
      return books.get(Number(info.lastInsertRowid))!
    },
    /** Links a PDF (chosen in main's file dialog) to a book, or unlinks it with null. Marks are kept. */
    setFile(id: number, filePath: string | null): Book {
      if (!bookStmts.get.get(id)) throw new Error(`Book ${id} not found`)
      bookStmts.setFile.run(filePath, now(), id)
      return books.get(id)!
    },
    /**
     * Changes a book. Reaching the last page finishes it; finishing sets the page to the end and
     * remembers the day; going back to reading forgets that day.
     */
    update(id: number, patch: BookUpdate): Book {
      const cur = books.get(id)
      if (!cur) throw new Error(`Book ${id} not found`)
      const next: Book = { ...cur, ...patch, updated_at: now() }
      if (next.total_pages > 0) next.current_page = Math.min(next.current_page, next.total_pages)
      if (patch.current_page !== undefined && patch.status === undefined) {
        if (next.total_pages > 0 && next.current_page >= next.total_pages) next.status = 'done'
        else if (next.current_page > 0 && next.status !== 'reading') next.status = 'reading'
      }
      if (next.status === 'done') {
        if (next.total_pages > 0) next.current_page = next.total_pages
        next.finished_on = cur.status === 'done' ? cur.finished_on : toISODate(clock())
      } else next.finished_on = null
      bookStmts.insertWithId.run(next)
      return next
    },
    /** Deletes a book and its marks, and returns both so Undo can put them back. */
    remove: db.transaction((id: number): BookBundle | null => {
      const cur = books.get(id)
      if (!cur) return null
      const removed = marks.list(id)
      markStmts.delByBook.run(id)
      bookStmts.del.run(id)
      return { book: cur, marks: removed }
    }),
    restore: db.transaction((list: BookBundle[]): Book[] => {
      for (const b of list) {
        bookStmts.insertWithId.run(b.book)
        for (const m of b.marks) writeMark(m)
      }
      return list.map((b) => books.get(b.book.id)!)
    })
  }

  /* ---------------- expenses ---------------- */
  const expenseStmts = {
    list: db.prepare<[], ExpenseRow>('SELECT * FROM expenses ORDER BY date DESC, id DESC'),
    get: db.prepare<[number], ExpenseRow>('SELECT * FROM expenses WHERE id = ?'),
    insert: db.prepare(
      'INSERT INTO expenses (kind, date, amount, category, note, created_at) VALUES (@kind, @date, @amount, @category, @note, @ts)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO expenses (id, kind, date, amount, category, note, created_at) VALUES (@id, @kind, @date, @amount, @category, @note, @created_at)'
    ),
    del: db.prepare('DELETE FROM expenses WHERE id = ?')
  }

  const expenses = {
    list(): Expense[] {
      return expenseStmts.list.all().map(toExpense)
    },
    create(input: ExpenseCreate): Expense {
      const info = expenseStmts.insert.run({
        ...input,
        kind: input.kind ?? 'expense',
        note: input.note ?? '',
        ts: now()
      })
      return toExpense(expenseStmts.get.get(Number(info.lastInsertRowid))!)
    },
    remove(id: number): Expense | null {
      const r = expenseStmts.get.get(id)
      if (r) expenseStmts.del.run(id)
      return r ? toExpense(r) : null
    },
    restore: db.transaction((list: Expense[]): Expense[] => {
      for (const e of list) expenseStmts.insertWithId.run(e)
      return list.map((e) => toExpense(expenseStmts.get.get(e.id)!))
    })
  }

  /* ---------------- countdowns ---------------- */
  const cdStmts = {
    list: db.prepare<[], CountdownRow>('SELECT * FROM countdowns ORDER BY date, id'),
    get: db.prepare<[number], CountdownRow>('SELECT * FROM countdowns WHERE id = ?'),
    insert: db.prepare(
      'INSERT INTO countdowns (title, date, on_clock, created_at) VALUES (@title, @date, @on_clock, @ts)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO countdowns (id, title, date, on_clock, created_at) VALUES (@id, @title, @date, @on_clock, @created_at)'
    ),
    del: db.prepare('DELETE FROM countdowns WHERE id = ?')
  }
  const writeCountdown = (c: Countdown): void => {
    cdStmts.insertWithId.run({ ...c, on_clock: c.on_clock ? 1 : 0 })
  }

  const countdowns = {
    list(): Countdown[] {
      return cdStmts.list.all().map(toCountdown)
    },
    get(id: number): Countdown | null {
      const r = cdStmts.get.get(id)
      return r ? toCountdown(r) : null
    },
    create(input: CountdownCreate): Countdown {
      const info = cdStmts.insert.run({
        title: input.title,
        date: input.date,
        on_clock: input.on_clock === false ? 0 : 1,
        ts: now()
      })
      return countdowns.get(Number(info.lastInsertRowid))!
    },
    update(id: number, patch: CountdownUpdate): Countdown {
      const cur = countdowns.get(id)
      if (!cur) throw new Error(`Countdown ${id} not found`)
      const next = { ...cur, ...patch }
      writeCountdown(next)
      return next
    },
    remove(id: number): Countdown | null {
      const cur = countdowns.get(id)
      if (cur) cdStmts.del.run(id)
      return cur
    },
    restore: db.transaction((list: Countdown[]): Countdown[] => {
      for (const c of list) writeCountdown(c)
      return list.map((c) => countdowns.get(c.id)!)
    })
  }

  /* ---------------- progress ---------------- */
  const progress = {
    /**
     * Raw history for the local dates from..to (inclusive). Timestamps are UTC, so the range is
     * widened by a day on each side; the renderer buckets by local date.
     */
    get(from: string, to: string): ProgressData {
      const lo = `${addDays(from, -1)}T00:00:00.000Z`
      const hi = `${addDays(to, 2)}T00:00:00.000Z`
      return {
        completions: logStmts.between.all(lo, hi),
        checkins: ckStmts.between.all(from, to).map(toCheckin),
        focus: focusStmts.since
          .all(lo)
          .filter((f) => f.ended_at < hi)
          .map(toFocus),
        habits: habitStmts.checksBetween.all(from, to)
      }
    }
  }

  /* ---------------- settings ---------------- */
  const setStmts = {
    all: db.prepare<[], { key: string; value: string }>('SELECT key, value FROM settings'),
    get: db.prepare<[string], { value: string }>('SELECT value FROM settings WHERE key = ?'),
    put: db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ),
    delAll: db.prepare('DELETE FROM settings')
  }

  const settings = {
    /** Known settings merged over defaults. Unknown or invalid stored values are ignored. */
    getAll(): Settings {
      const out: Settings = { ...DEFAULT_SETTINGS }
      for (const { key, value } of setStmts.all.all()) {
        if (!(key in DEFAULT_SETTINGS)) continue
        try {
          Object.assign(out, settingsPatch({ [key]: JSON.parse(value) }))
        } catch {
          /* ignore corrupt value, keep default */
        }
      }
      return out
    },
    set: db.transaction((patch: Partial<Settings>): Settings => {
      for (const [k, v] of Object.entries(patch)) setStmts.put.run(k, JSON.stringify(v))
      return settings.getAll()
    }),
    /** Internal keys (window state, timer state). */
    getRaw<T>(key: string): T | null {
      const r = setStmts.get.get(key)
      if (!r) return null
      try {
        return JSON.parse(r.value) as T
      } catch {
        return null
      }
    },
    setRaw(key: string, value: unknown): void {
      setStmts.put.run(key, JSON.stringify(value))
    }
  }

  /* ---------------- whole-database operations ---------------- */
  const data = {
    exportAll(): BackupData {
      return {
        app: 'paperboard',
        version: 6,
        exported_at: now(),
        tasks: tasks.list(),
        events: events.ownList(),
        notes: notes.list(),
        focus_sessions: focus.all(),
        settings: settings.getAll(),
        subscriptions: subscriptions.list().map(({ name, url }) => ({ name, url })),
        task_completions: logStmts.all.all(),
        // Answers for linked calendars' events are kept only while the event exists locally;
        // after an import those events get new ids, so their answers are stored detached.
        event_checkins: ckStmts.all.all().map(toCheckin),
        habits: habits.list(),
        habit_checks: habitStmts.checksAll.all(),
        journal: journalStmts.all.all().map(toJournal),
        books: bookStmts.list.all().map(toBook),
        expenses: expenses.list(),
        countdowns: countdowns.list(),
        book_marks: markStmts.all.all().flatMap((r) => toMark(r) ?? [])
      }
    },
    /** Deletes all user data. Keeps internal keys such as window position unless `everything` is set. */
    clear: db.transaction((everything = false): void => {
      db.exec(
        `DELETE FROM tasks; DELETE FROM events; DELETE FROM notes; DELETE FROM focus_sessions; DELETE FROM subscriptions;
         DELETE FROM task_completions; DELETE FROM event_checkins; DELETE FROM habits; DELETE FROM habit_checks;
         DELETE FROM journal; DELETE FROM books; DELETE FROM book_marks; DELETE FROM expenses; DELETE FROM countdowns;`
      )
      if (everything) setStmts.delAll.run()
      else {
        const keys = Object.keys(DEFAULT_SETTINGS)
        db.prepare(`DELETE FROM settings WHERE key IN (${keys.map(() => '?').join(',')})`).run(...keys)
      }
    }),
    importAll: db.transaction((b: BackupData): BackupCounts => {
      data.clear(false)
      for (const t of b.tasks) insertTaskRow(t)
      for (const e of b.events) writeEvent({ ...e, subscription_id: null })
      for (const sub of b.subscriptions) if (!subscriptions.hasUrl(sub.url)) subscriptions.add(sub)
      for (const n of b.notes) writeNote(n)
      for (const s of b.focus_sessions) focusStmts.insertWithId.run({ ...s, completed: s.completed ? 1 : 0 })
      for (const h of b.habits) habitStmts.insertWithId.run(h)
      const habitIds = new Set(b.habits.map((h) => h.id))
      for (const c of b.habit_checks) if (habitIds.has(c.habit_id)) habitStmts.check.run(c.habit_id, c.date)
      for (const j of b.journal) journalStmts.put.run(j)
      for (const x of b.books) bookStmts.insertWithId.run(x)
      const bookIds = new Set(b.books.map((x) => x.id))
      for (const m of b.book_marks) if (bookIds.has(m.book_id)) writeMark(m)
      for (const x of b.expenses) expenseStmts.insertWithId.run(x)
      for (const x of b.countdowns) writeCountdown(x)
      const ownIds = new Set(b.events.map((e) => e.id))
      for (const c of b.task_completions) logStmts.add.run(c.task_id, c.title, c.done_at)
      for (const c of b.event_checkins) {
        // Answers that belonged to linked calendars' events are kept, detached from any event.
        const eventId = c.event_id !== null && ownIds.has(c.event_id) ? c.event_id : null
        ckStmts.insertRaw.run({ ...c, event_id: eventId })
      }
      settings.set(b.settings)
      return {
        tasks: b.tasks.length,
        events: b.events.length,
        notes: b.notes.length,
        focus_sessions: b.focus_sessions.length
      }
    }),
    isEmpty(): boolean {
      const r = db
        .prepare<[], { n: number }>(
          `SELECT (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM events) + (SELECT COUNT(*) FROM notes)
           + (SELECT COUNT(*) FROM habits) + (SELECT COUNT(*) FROM journal) + (SELECT COUNT(*) FROM books)
           + (SELECT COUNT(*) FROM expenses) + (SELECT COUNT(*) FROM countdowns) AS n`
        )
        .get()
      return (r?.n ?? 0) === 0
    }
  }

  return {
    tasks,
    events,
    checkins,
    subscriptions,
    notes,
    focus,
    habits,
    journal,
    books,
    marks,
    expenses,
    countdowns,
    progress,
    settings,
    data
  }
}

export type Repos = ReturnType<typeof createRepos>
