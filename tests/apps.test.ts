import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migrations, runMigrations } from '../src/main/db/migrations'
import { createRepos, type Repos } from '../src/main/db/repos'
import { weeklyReview } from '../src/main/reminders'
import { FolderSync, SYNC_FILE } from '../src/main/sync'
import { FocusTimer } from '../src/main/timer'
import { bestStreak, checksByHabit, habitStreak, weekEnding } from '@shared/habits'
import { createTranslator, parseAmount } from '@shared/i18n'
import { focusByTask, summarize } from '@shared/progress'
import { childrenByParent, filterTasks, nextDueDate, taskTags, titleWithoutTags, upNext } from '@shared/tasks'
import type { ProgressData, Task } from '@shared/types'
import * as v from '@shared/validate'

/** Local noon of a date, as the repos' clock. */
const at = (date: string, hhmm = '12:00'): Date => new Date(`${date}T${hhmm}:00`)

let db: Database.Database
let repos: Repos
let now: Date

beforeEach(() => {
  db = new Database(':memory:')
  runMigrations(db)
  now = at('2026-12-10') // a Thursday
  repos = createRepos(db, () => now)
})

describe('migration 5', () => {
  it('adds the new columns with empty defaults to an existing database', () => {
    const old = new Database(':memory:')
    runMigrations(
      old,
      migrations.filter((m) => m.version <= 4)
    )
    old
      .prepare(
        "INSERT INTO tasks (title, done, priority, due_date, created_at, updated_at) VALUES ('Old', 0, 2, NULL, 'x', 'x')"
      )
      .run()
    old.prepare("INSERT INTO notes (title, body, updated_at) VALUES ('N', 'b', 'x')").run()
    expect(runMigrations(old)).toBe(Math.max(...migrations.map((m) => m.version)))
    const r = createRepos(old)
    expect(r.tasks.list()[0]).toMatchObject({ title: 'Old', rrule: null, parent_id: null })
    expect(r.notes.list()[0]).toMatchObject({ title: 'N', pinned: false })
    expect(r.habits.list()).toEqual([])
  })
})

describe('repeating tasks', () => {
  it('finds the next date after the due date and after today', () => {
    // Weekly on Monday; due last Monday (overdue): next Monday after today.
    expect(nextDueDate({ rrule: 'FREQ=WEEKLY;BYDAY=MO', due_date: '2026-12-07' }, '2026-12-10')).toBe('2026-12-14')
    // Ticked early: the one after the due date.
    expect(nextDueDate({ rrule: 'FREQ=DAILY', due_date: '2026-12-12' }, '2026-12-10')).toBe('2026-12-13')
    // No date: from today.
    expect(nextDueDate({ rrule: 'FREQ=DAILY', due_date: null }, '2026-12-10')).toBe('2026-12-11')
    // Monthly on the 31st skips short months.
    expect(nextDueDate({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=31', due_date: '2026-12-31' }, '2026-12-31')).toBe(
      '2027-01-31'
    )
    // An end date that has passed: no next date. A COUNT is ignored (the rule is re-anchored each time).
    expect(nextDueDate({ rrule: 'FREQ=DAILY;UNTIL=20261210', due_date: '2026-12-10' }, '2026-12-10')).toBeNull()
    expect(nextDueDate({ rrule: 'FREQ=DAILY;COUNT=1', due_date: '2026-12-10' }, '2026-12-10')).toBe('2026-12-11')
    expect(nextDueDate({ rrule: null, due_date: '2026-12-10' }, '2026-12-10')).toBeNull()
  })

  it('moves to the next date when ticked, logs it, unticks subtasks, and Undo puts it back', () => {
    const t = repos.tasks.create({ title: 'Gym', due_date: '2026-12-10', rrule: 'FREQ=WEEKLY;BYDAY=TH' })
    const sub = repos.tasks.create({ title: 'Pack bag', parent_id: t.id })
    repos.tasks.update(sub.id, { done: true })
    const before = [repos.tasks.get(t.id)!, repos.tasks.get(sub.id)!]

    const moved = repos.tasks.update(t.id, { done: true })
    expect(moved).toMatchObject({ done: false, due_date: '2026-12-17' })
    expect(repos.tasks.get(sub.id)!.done).toBe(false)
    const log = repos.progress.get('2026-12-10', '2026-12-10').completions
    expect(log.map((c) => c.title)).toEqual(['Pack bag', 'Gym'])

    repos.tasks.undoRepeat(before)
    expect(repos.tasks.get(t.id)).toMatchObject({ done: false, due_date: '2026-12-10' })
    expect(repos.tasks.get(sub.id)!.done).toBe(true)
    expect(repos.progress.get('2026-12-10', '2026-12-10').completions.map((c) => c.title)).toEqual(['Pack bag'])
  })

  it('is simply done when the rule has no further date', () => {
    const t = repos.tasks.create({ title: 'Last', due_date: '2026-12-10', rrule: 'FREQ=DAILY;UNTIL=20261210' })
    expect(repos.tasks.update(t.id, { done: true })).toMatchObject({ done: true, due_date: '2026-12-10' })
  })
})

describe('subtasks', () => {
  it('nests one level, and deleting a parent deletes its subtasks (restored by Undo)', () => {
    const p = repos.tasks.create({ title: 'Trip' })
    const a = repos.tasks.create({ title: 'Tickets', parent_id: p.id })
    const b = repos.tasks.create({ title: 'Hotel', parent_id: a.id, rrule: 'FREQ=DAILY' })
    expect(b).toMatchObject({ parent_id: p.id, rrule: null }) // goes to the top task, never repeats
    expect(() => repos.tasks.create({ title: 'x', parent_id: 999 })).toThrow(/not found/)

    const removed = repos.tasks.remove(p.id)
    expect(removed.map((t) => t.title)).toEqual(['Trip', 'Tickets', 'Hotel'])
    expect(repos.tasks.list()).toEqual([])
    repos.tasks.restore(removed)
    expect(repos.tasks.list().map((t) => t.title)).toEqual(['Trip', 'Tickets', 'Hotel'])
  })

  it('clears a done task together with its subtasks', () => {
    const p = repos.tasks.create({ title: 'Done parent' })
    repos.tasks.create({ title: 'Open child', parent_id: p.id })
    const keep = repos.tasks.create({ title: 'Open parent' })
    const doneChild = repos.tasks.create({ title: 'Done child', parent_id: keep.id })
    repos.tasks.update(p.id, { done: true })
    repos.tasks.update(doneChild.id, { done: true })
    const removed = repos.tasks.clearCompleted()
    expect(removed.map((t) => t.title).sort()).toEqual(['Done child', 'Done parent', 'Open child'])
    expect(repos.tasks.list().map((t) => t.title)).toEqual(['Open parent'])
  })

  it('groups subtasks under their parent, and Up next leaves them out', () => {
    const p = repos.tasks.create({ title: 'P', priority: 1 })
    repos.tasks.create({ title: 'C', parent_id: p.id, priority: 3 })
    const all = repos.tasks.list()
    expect(
      childrenByParent(all)
        .get(p.id)
        ?.map((t) => t.title)
    ).toEqual(['C'])
    expect(upNext(all, '2026-12-10').map((t) => t.title)).toEqual(['P'])
  })
})

describe('tags', () => {
  const mk = (id: number, title: string, parent_id: number | null = null): Task => ({
    id,
    title,
    done: false,
    priority: 2,
    due_date: null,
    rrule: null,
    parent_id,
    created_at: '',
    updated_at: ''
  })

  it('reads #tags from titles, in any script', () => {
    expect(taskTags('Call bank #Home #urgent #home')).toEqual(['home', 'urgent'])
    expect(taskTags('दूध लाना #घर')).toEqual(['घर'])
    expect(taskTags('Issue#12 is not a tag')).toEqual([])
    expect(titleWithoutTags('Call bank #home today')).toBe('Call bank today')
    expect(titleWithoutTags('#only')).toBe('#only')
  })

  it('filters by tag and search, showing a parent when a subtask matches', () => {
    const list = [mk(1, 'Plan trip #travel'), mk(2, 'Buy milk'), mk(3, 'Book hotel #booking', 1)]
    expect(filterTasks(list, 'all', '', 'travel').map((t) => t.id)).toEqual([1])
    expect(filterTasks(list, 'all', '', 'booking').map((t) => t.id)).toEqual([1])
    expect(filterTasks(list, 'all', '#tra').map((t) => t.id)).toEqual([1])
    expect(filterTasks(list, 'all', 'hotel').map((t) => t.id)).toEqual([1])
    expect(filterTasks(list, 'all', '').map((t) => t.id)).toEqual([1, 2])
  })
})

describe('notes', () => {
  it('lists pinned notes first; pinning does not change "last edited"', () => {
    const a = repos.notes.create({ title: 'Old' })
    now = at('2026-12-10', '13:00')
    repos.notes.create({ title: 'New' })
    const pinned = repos.notes.update(a.id, { pinned: true })
    expect(pinned.updated_at).toBe(a.updated_at)
    expect(repos.notes.list().map((n) => n.title)).toEqual(['Old', 'New'])
  })
})

describe('habits', () => {
  it('ticks, lists, deletes with history and restores', () => {
    const h = repos.habits.create('Walk')
    repos.habits.set(h.id, '2026-12-09', true)
    repos.habits.set(h.id, '2026-12-10', true)
    repos.habits.set(h.id, '2026-12-10', true) // twice is still once
    expect(repos.habits.checks('2026-12-01')).toHaveLength(2)
    repos.habits.set(h.id, '2026-12-09', false)
    expect(repos.habits.checks('2026-12-01')).toEqual([{ habit_id: h.id, date: '2026-12-10' }])

    const bundle = repos.habits.remove(h.id)!
    expect(bundle.dates).toEqual(['2026-12-10'])
    expect(repos.habits.list()).toEqual([])
    expect(repos.habits.checks('2026-12-01')).toEqual([])
    repos.habits.restore(bundle)
    expect(repos.habits.list()).toEqual([h])
    expect(repos.habits.checks('2026-12-01')).toHaveLength(1)
    expect(() => repos.habits.set(999, '2026-12-10', true)).toThrow(/not found/)
  })

  it('counts streaks', () => {
    const dates = new Set(['2026-12-05', '2026-12-06', '2026-12-08', '2026-12-09'])
    expect(habitStreak(dates, '2026-12-10')).toBe(2) // today not ticked yet: ends yesterday
    expect(habitStreak(new Set([...dates, '2026-12-10']), '2026-12-10')).toBe(3)
    expect(habitStreak(dates, '2026-12-11')).toBe(0)
    expect(bestStreak(dates)).toBe(2)
    expect(bestStreak(undefined)).toBe(0)
    expect(
      checksByHabit([{ habit_id: 1, date: 'a' }])
        .get(1)
        ?.has('a')
    ).toBe(true)
    expect(weekEnding('2026-12-10')).toEqual([
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10'
    ])
  })
})

describe('journal', () => {
  it('saves one entry per day and removes an empty one', () => {
    expect(repos.journal.get('2026-12-10')).toBeNull()
    repos.journal.save('2026-12-10', { mood: 4 })
    const e = repos.journal.save('2026-12-10', { body: 'A good day' })
    expect(e).toMatchObject({ date: '2026-12-10', mood: 4, body: 'A good day' })
    expect(repos.journal.days()).toEqual([{ date: '2026-12-10', mood: 4 }])
    expect(repos.journal.save('2026-12-10', { mood: null, body: '  ' })).toBeNull()
    expect(repos.journal.days()).toEqual([])
  })
})

describe('reading list', () => {
  it('finishes a book at its last page and starts it again', () => {
    const b = repos.books.create({ title: 'Book', total_pages: 100, status: 'want' })
    expect(b).toMatchObject({ status: 'want', current_page: 0, finished_on: null })
    expect(repos.books.update(b.id, { current_page: 30 })).toMatchObject({ status: 'reading', current_page: 30 })
    expect(repos.books.update(b.id, { current_page: 150 })).toMatchObject({
      status: 'done',
      current_page: 100,
      finished_on: '2026-12-10'
    })
    expect(repos.books.update(b.id, { status: 'reading', current_page: 0 })).toMatchObject({
      status: 'reading',
      current_page: 0,
      finished_on: null
    })
    const removed = repos.books.remove(b.id)!
    repos.books.restore([removed])
    expect(repos.books.list()).toHaveLength(1)
  })
})

describe('expenses and countdowns', () => {
  it('stores amounts in minor units', () => {
    const e = repos.expenses.create({ date: '2026-12-10', amount: 12050, category: 'food', note: 'Lunch' })
    expect(repos.expenses.list()).toEqual([e])
    const removed = repos.expenses.remove(e.id)!
    expect(repos.expenses.list()).toEqual([])
    repos.expenses.restore([removed])
    expect(repos.expenses.list()).toEqual([e])
  })

  it('stores income next to expenses and defaults old entries to expenses', () => {
    const spent = repos.expenses.create({ date: '2026-12-09', amount: 5000, category: 'food' })
    const paid = repos.expenses.create({ kind: 'income', date: '2026-12-10', amount: 9_000_000, category: 'salary' })
    expect(spent.kind).toBe('expense')
    expect(paid.kind).toBe('income')
    expect(repos.expenses.list()).toEqual([paid, spent])
    repos.expenses.remove(paid.id)
    repos.expenses.restore([paid])
    expect(repos.expenses.list()).toEqual([paid, spent])
    // Backups made before income existed have no kind.
    const { kind: _kind, ...old } = spent
    expect(v.expense(old).kind).toBe('expense')
  })

  it('parses typed amounts', () => {
    expect(parseAmount('120.5')).toBe(12050)
    expect(parseAmount('1,240')).toBe(124000)
    expect(parseAmount('₹ 99')).toBe(9900)
    expect(parseAmount('.5')).toBe(50)
    expect(parseAmount('0')).toBeNull()
    expect(parseAmount('1.234')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('')).toBeNull()
  })

  it('formats money in the chosen currency', () => {
    const tr = createTranslator('en')
    expect(new Intl.NumberFormat(tr.tag, { style: 'currency', currency: 'INR' }).format(1)).toContain('1')
  })

  it('keeps countdowns sorted by date and toggles "Show on Clock"', () => {
    const late = repos.countdowns.create({ title: 'Trip', date: '2027-01-20' })
    const soon = repos.countdowns.create({ title: 'Exam', date: '2026-12-20', on_clock: false })
    expect(repos.countdowns.list().map((c) => c.title)).toEqual(['Exam', 'Trip'])
    expect(late.on_clock).toBe(true)
    expect(repos.countdowns.update(soon.id, { on_clock: true }).on_clock).toBe(true)
  })
})

describe('validation of the new inputs', () => {
  it('rejects bad values', () => {
    expect(() => v.expenseCreate({ date: '2026-12-10', amount: 1.5, category: 'food' })).toThrow()
    expect(() => v.expenseCreate({ date: '2026-12-10', amount: 100, category: 'cars' })).toThrow()
    expect(() => v.expenseCreate({ kind: 'income', date: '2026-12-10', amount: 100, category: 'food' })).toThrow()
    expect(() => v.expenseCreate({ kind: 'expense', date: '2026-12-10', amount: 100, category: 'salary' })).toThrow()
    expect(() => v.expenseCreate({ kind: 'loan', date: '2026-12-10', amount: 100, category: 'other' })).toThrow()
    expect(() => v.bookUpdate({ current_page: -1 })).toThrow()
    expect(() => v.journalUpdate({ mood: 6 })).toThrow()
    expect(() => v.taskCreate({ title: 'x', parent_id: 0 })).toThrow()
    expect(() => v.taskCreate({ title: 'x', rrule: 'FREQ=SOMETIMES' })).toThrow()
    expect(() => v.noteUpdate({ pinned: 'yes' })).toThrow()
    expect(v.countdownCreate({ title: ' Exam ', date: '2026-12-20' })).toEqual({ title: 'Exam', date: '2026-12-20' })
  })

  it('reads a version 4 backup without the new data', () => {
    const b = v.backup({ app: 'paperboard', version: 4, tasks: [], events: [], notes: [] })
    expect(b).toMatchObject({
      version: 6,
      habits: [],
      journal: [],
      books: [],
      expenses: [],
      countdowns: [],
      book_marks: []
    })
  })
})

describe('backup version 5', () => {
  it('round-trips the mini apps', () => {
    const h = repos.habits.create('Read')
    repos.habits.set(h.id, '2026-12-10', true)
    repos.journal.save('2026-12-10', { mood: 5, body: 'Great' })
    repos.books.create({ title: 'B', total_pages: 10 })
    repos.expenses.create({ date: '2026-12-10', amount: 500, category: 'fun' })
    repos.countdowns.create({ title: 'C', date: '2027-01-01' })
    const p = repos.tasks.create({ title: 'P', rrule: 'FREQ=DAILY', due_date: '2026-12-10' })
    repos.tasks.create({ title: 'S', parent_id: p.id })
    const n = repos.notes.create({ title: 'N' })
    repos.notes.update(n.id, { pinned: true })

    const json = JSON.parse(JSON.stringify(repos.data.exportAll())) as unknown
    const other = new Database(':memory:')
    runMigrations(other)
    const r2 = createRepos(other)
    r2.data.importAll(v.backup(json))
    expect(r2.habits.list()).toEqual(repos.habits.list())
    expect(r2.habits.checks('2026-01-01')).toEqual(repos.habits.checks('2026-01-01'))
    expect(r2.journal.get('2026-12-10')).toEqual(repos.journal.get('2026-12-10'))
    expect(r2.books.list()).toEqual(repos.books.list())
    expect(r2.expenses.list()).toEqual(repos.expenses.list())
    expect(r2.countdowns.list()).toEqual(repos.countdowns.list())
    expect(r2.tasks.list()).toEqual(repos.tasks.list())
    expect(r2.notes.list()[0]?.pinned).toBe(true)
  })
})

describe('progress with habits and focus per task', () => {
  const session = (task_id: number | null, task_title: string | null, start: string, end: string) => ({
    id: Math.random(),
    mode: 'focus' as const,
    started_at: at('2026-12-09', start).toISOString(),
    ended_at: at('2026-12-09', end).toISOString(),
    completed: true,
    task_id,
    task_title
  })

  it('counts habit ticks as things done, and sums focus time per task', () => {
    const data: ProgressData = {
      completions: [],
      checkins: [],
      focus: [
        session(1, 'Write report', '09:00', '09:25'),
        session(1, 'Write report v2', '10:00', '10:25'),
        session(2, 'Study', '11:00', '11:40'),
        session(null, null, '12:00', '12:25')
      ],
      habits: [
        { habit_id: 1, date: '2026-12-09' },
        { habit_id: 2, date: '2026-12-09' }
      ]
    }
    const s = summarize(data, '2026-12-07', '2026-12-13', '2026-12-10')
    expect(s.habitChecks).toBe(2)
    expect(s.total).toBe(4 + 2)
    expect(s.days[2]).toMatchObject({ habits: 2, focus: 4, total: 6 })
    expect(focusByTask(data, '2026-12-07', '2026-12-13')).toEqual([
      { task_id: 1, title: 'Write report v2', minutes: 50, sessions: 2 },
      { task_id: 2, title: 'Study', minutes: 40, sessions: 1 }
    ])
  })
})

describe('focus on a task', () => {
  afterEach(() => vi.useRealTimers())

  it('saves the task with the session, and forgets a deleted task', () => {
    vi.useFakeTimers()
    let ms = 1_700_000_000_000
    const task = repos.tasks.create({ title: 'Essay' })
    const timer = new FocusTimer(repos, () => ms)
    timer.setTask(task.id)
    timer.start()
    ms += 25 * 60_000
    vi.advanceTimersByTime(25 * 60_000)
    expect(repos.focus.all()[0]).toMatchObject({ completed: true, task_id: task.id, task_title: 'Essay' })
    // The break after it counts towards no task, and the task stays chosen for the next session.
    expect(timer.get()).toMatchObject({ mode: 'short', taskId: task.id })
    timer.taskRemoved([task.id])
    expect(timer.get().taskId).toBeNull()
    timer.dispose()
  })
})

describe('weekly review', () => {
  const tr = createTranslator('en')
  const empty = (): ProgressData => ({ completions: [], checkins: [], focus: [], habits: [] })

  it('comes on Sunday evening, once', () => {
    const sunday = at('2026-12-13', '18:30')
    expect(weeklyReview(at('2026-12-13', '17:59'), new Set(), empty, tr)).toBeNull()
    expect(weeklyReview(at('2026-12-12', '19:00'), new Set(), empty, tr)).toBeNull()
    const note = weeklyReview(
      sunday,
      new Set(),
      () => ({ ...empty(), habits: [{ habit_id: 1, date: '2026-12-10' }] }),
      tr
    )
    expect(note).toMatchObject({ kind: 'review', key: 'review:2026-12-13', title: 'Your week' })
    expect(note!.body).toContain('1 thing done')
    expect(note!.body).toContain('1 habit ticked off')
    expect(weeklyReview(sunday, new Set(['review:2026-12-13']), empty, tr)).toBeNull()
  })
})

describe('sync folder', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pb-sync-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function device(name: string, clock: () => Date): { repos: Repos; sync: FolderSync; imported: () => number } {
    const d = new Database(':memory:')
    runMigrations(d)
    const r = createRepos(d, clock)
    let n = 0
    const sync = new FolderSync({ repos: r, onImported: () => n++, onStatus: () => {}, clock, deviceName: name })
    return { repos: r, sync, imported: () => n }
  }

  it('writes, reads the other computer’s changes, and keeps a conflict copy', async () => {
    let ms = Date.parse('2026-12-10T10:00:00Z')
    const clock = (): Date => new Date(ms)
    const a = device('Laptop', clock)
    const b = device('Desktop', clock)

    a.repos.tasks.create({ title: 'From laptop' })
    await a.sync.choose(dir)
    expect(existsSync(join(dir, SYNC_FILE))).toBe(true)
    expect(a.sync.status()).toMatchObject({ folder: dir, last_error: null })

    // The second computer joins: the folder's data wins, its own data is kept in a conflict file.
    b.repos.tasks.create({ title: 'From desktop' })
    ms += 1000
    await b.sync.choose(dir)
    expect(b.repos.tasks.list().map((t) => t.title)).toEqual(['From laptop'])
    expect(b.imported()).toBe(1)
    const conflict = b.sync.status().last_conflict!
    expect(JSON.parse(readFileSync(conflict, 'utf8')).tasks[0].title).toBe('From desktop')

    // A change on the desktop reaches the laptop.
    b.repos.habits.create('Stretch')
    b.sync.changed()
    ms += 1000
    await b.sync.syncNow()
    ms += 1000
    await a.sync.syncNow()
    expect(a.repos.habits.list().map((h) => h.title)).toEqual(['Stretch'])
    expect(a.imported()).toBe(1)

    // Nothing new: nothing is imported again.
    await a.sync.syncNow()
    expect(a.imported()).toBe(1)

    a.sync.stop()
    expect(a.sync.status().folder).toBeNull()
    expect(readdirSync(dir).filter((f) => f.startsWith('Paperboard-conflict-'))).toHaveLength(1)
    a.sync.dispose()
    b.sync.dispose()
  })

  it('reports a file that is not a sync file', async () => {
    const a = device('Laptop', () => new Date())
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, SYNC_FILE), '{"hello": 1}')
    await a.sync.choose(dir)
    expect(a.sync.status().last_error).toMatch(/not a Paperboard sync file/)
    a.sync.dispose()
  })
})
