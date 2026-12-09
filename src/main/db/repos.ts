import type Database from 'better-sqlite3'
import {
  DEFAULT_SETTINGS,
  type BackupCounts,
  type BackupData,
  type CalendarEvent,
  type EditScope,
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
  type Settings,
  type Subscription,
  type SubscriptionCreate,
  type Task,
  type TaskCreate,
  type TaskUpdate
} from '@shared/types'
import { addDays, diffDays } from '@shared/date'
import type { ParsedIcsEvent } from '@shared/ics'
import { occurrenceDates, ruleContinuingFrom, ruleEndingBefore, tryParseRRule } from '@shared/recurrence'
import { settingsPatch } from '@shared/validate'

type Db = Database.Database

interface TaskRow {
  id: number
  title: string
  done: number
  priority: number
  due_date: string | null
  created_at: string
  updated_at: string
}

interface FocusRow {
  id: number
  mode: string
  started_at: string
  ended_at: string
  completed: number
}

const toTask = (r: TaskRow): Task => ({
  id: r.id,
  title: r.title,
  done: r.done === 1,
  priority: (r.priority >= 1 && r.priority <= 3 ? r.priority : 2) as Priority,
  due_date: r.due_date,
  created_at: r.created_at,
  updated_at: r.updated_at
})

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

const toFocus = (r: FocusRow): FocusSession => ({
  id: r.id,
  mode: r.mode as FocusMode,
  started_at: r.started_at,
  ended_at: r.ended_at,
  completed: r.completed === 1
})

export type Clock = () => Date

export function createRepos(db: Db, clock: Clock = () => new Date()) {
  const now = (): string => clock().toISOString()

  /* ---------------- tasks ---------------- */
  const taskStmts = {
    list: db.prepare<[], TaskRow>('SELECT * FROM tasks ORDER BY id'),
    get: db.prepare<[number], TaskRow>('SELECT * FROM tasks WHERE id = ?'),
    insert: db.prepare(
      'INSERT INTO tasks (title, done, priority, due_date, created_at, updated_at) VALUES (@title, 0, @priority, @due_date, @ts, @ts)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO tasks (id, title, done, priority, due_date, created_at, updated_at) VALUES (@id, @title, @done, @priority, @due_date, @created_at, @updated_at)'
    ),
    del: db.prepare('DELETE FROM tasks WHERE id = ?'),
    doneList: db.prepare<[], TaskRow>('SELECT * FROM tasks WHERE done = 1 ORDER BY id'),
    delDone: db.prepare('DELETE FROM tasks WHERE done = 1')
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
    create(input: TaskCreate): Task {
      const info = taskStmts.insert.run({
        title: input.title,
        priority: input.priority ?? 2,
        due_date: input.due_date ?? null,
        ts: now()
      })
      return tasks.get(Number(info.lastInsertRowid))!
    },
    update(id: number, patch: TaskUpdate): Task {
      const cur = tasks.get(id)
      if (!cur) throw new Error(`Task ${id} not found`)
      const next: Task = { ...cur, ...patch, updated_at: now() }
      insertTaskRow(next)
      return next
    },
    remove(id: number): Task | null {
      const cur = tasks.get(id)
      if (cur) taskStmts.del.run(id)
      return cur
    },
    restore: db.transaction((list: Task[]): Task[] => {
      for (const t of list) insertTaskRow(t)
      return list.map((t) => tasks.get(t.id)!)
    }),
    clearCompleted: db.transaction((): Task[] => {
      const removed = taskStmts.doneList.all().map(toTask)
      taskStmts.delDone.run()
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
          insertEvent(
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
          if (!hasOccurrences({ ...cur, exdates: addExdate(cur.exdates, occ) })) evStmts.del.run(cur.id)
          return events.list()
        }

        // "following": end the old series the day before, start a new series from this occurrence.
        const ending = ruleEndingBefore(cur.date, cur.rrule, occ)
        const continuing = patch.rrule !== undefined ? patch.rrule : ruleContinuingFrom(cur.date, cur.rrule, occ)
        if (ending === null) evStmts.del.run(cur.id)
        else writeEvent({ ...cur, rrule: ending, exdates: cur.exdates.filter((d) => d < occ) })
        const startDate = patch.date ?? occ
        insertEvent(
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
    list: db.prepare<[], Note>('SELECT * FROM notes ORDER BY updated_at DESC, id DESC'),
    get: db.prepare<[number], Note>('SELECT * FROM notes WHERE id = ?'),
    insert: db.prepare('INSERT INTO notes (title, body, updated_at) VALUES (@title, @body, @ts)'),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO notes (id, title, body, updated_at) VALUES (@id, @title, @body, @updated_at)'
    ),
    del: db.prepare('DELETE FROM notes WHERE id = ?')
  }

  const notes = {
    list(): Note[] {
      return noteStmts.list.all()
    },
    get(id: number): Note | null {
      return noteStmts.get.get(id) ?? null
    },
    create(input: NoteCreate = {}): Note {
      const info = noteStmts.insert.run({ title: input.title ?? '', body: input.body ?? '', ts: now() })
      return notes.get(Number(info.lastInsertRowid))!
    },
    update(id: number, patch: NoteUpdate): Note {
      const cur = notes.get(id)
      if (!cur) throw new Error(`Note ${id} not found`)
      const next: Note = { ...cur, ...patch, updated_at: now() }
      noteStmts.insertWithId.run(next)
      return next
    },
    remove(id: number): Note | null {
      const cur = notes.get(id)
      if (cur) noteStmts.del.run(id)
      return cur
    },
    restore: db.transaction((list: Note[]): Note[] => {
      for (const n of list) noteStmts.insertWithId.run(n)
      return list.map((n) => notes.get(n.id)!)
    })
  }

  /* ---------------- focus sessions ---------------- */
  const focusStmts = {
    since: db.prepare<[string], FocusRow>('SELECT * FROM focus_sessions WHERE ended_at >= ? ORDER BY ended_at'),
    all: db.prepare<[], FocusRow>('SELECT * FROM focus_sessions ORDER BY id'),
    insert: db.prepare(
      'INSERT INTO focus_sessions (mode, started_at, ended_at, completed) VALUES (@mode, @started_at, @ended_at, @completed)'
    ),
    insertWithId: db.prepare(
      'INSERT OR REPLACE INTO focus_sessions (id, mode, started_at, ended_at, completed) VALUES (@id, @mode, @started_at, @ended_at, @completed)'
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
        version: 3,
        exported_at: now(),
        tasks: tasks.list(),
        events: events.ownList(),
        notes: notes.list(),
        focus_sessions: focus.all(),
        settings: settings.getAll(),
        subscriptions: subscriptions.list().map(({ name, url }) => ({ name, url }))
      }
    },
    /** Deletes all user data. Keeps internal keys such as window position unless `everything` is set. */
    clear: db.transaction((everything = false): void => {
      db.exec(
        'DELETE FROM tasks; DELETE FROM events; DELETE FROM notes; DELETE FROM focus_sessions; DELETE FROM subscriptions;'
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
      for (const n of b.notes) noteStmts.insertWithId.run(n)
      for (const s of b.focus_sessions) focusStmts.insertWithId.run({ ...s, completed: s.completed ? 1 : 0 })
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
          'SELECT (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM events) + (SELECT COUNT(*) FROM notes) AS n'
        )
        .get()
      return (r?.n ?? 0) === 0
    }
  }

  return { tasks, events, subscriptions, notes, focus, settings, data }
}

export type Repos = ReturnType<typeof createRepos>
