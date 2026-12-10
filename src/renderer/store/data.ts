import { create } from 'zustand'
import { addDays, startOfDayIso, toISODate } from '@shared/date'
import {
  DEFAULT_SETTINGS,
  type Book,
  type BookCreate,
  type BookUpdate,
  type CalendarEvent,
  type Countdown,
  type CountdownCreate,
  type CountdownUpdate,
  type Expense,
  type ExpenseCreate,
  type Habit,
  type HabitCheck,
  type SyncStatus,
  type CheckinStatus,
  type EditScope,
  type EventCheckin,
  type EventCreate,
  type EventUpdate,
  type FocusMode,
  type Note,
  type NoteUpdate,
  type Settings,
  type Subscription,
  type Task,
  type TaskCreate,
  type TaskUpdate,
  type TimerState
} from '@shared/types'
import { getI18n } from '../i18n'
import { api, call } from '../lib/api'
import { showToast } from './ui'

interface DataState {
  ready: boolean
  settings: Settings
  tasks: Task[]
  events: CalendarEvent[]
  /** "Was it completed?" answers of roughly the last year. */
  checkins: EventCheckin[]
  subscriptions: Subscription[]
  notes: Note[]
  focusToday: number
  timer: TimerState
  fullscreen: boolean
  miniOpen: boolean
  habits: Habit[]
  /** Habit ticks of roughly the last year. */
  habitChecks: HabitCheck[]
  books: Book[]
  expenses: Expense[]
  countdowns: Countdown[]
  sync: SyncStatus
}

const IDLE_TIMER: TimerState = {
  mode: 'focus',
  status: 'idle',
  endsAt: null,
  remainingMs: 25 * 60_000,
  durationMs: 25 * 60_000,
  cycleCount: 0,
  startedAt: null,
  taskId: null
}

export const useData = create<DataState>(() => ({
  ready: false,
  settings: DEFAULT_SETTINGS,
  tasks: [],
  events: [],
  checkins: [],
  subscriptions: [],
  notes: [],
  focusToday: 0,
  timer: IDLE_TIMER,
  fullscreen: false,
  miniOpen: false,
  habits: [],
  habitChecks: [],
  books: [],
  expenses: [],
  countdowns: [],
  sync: { folder: null, last_sync: null, last_error: null, last_conflict: null }
}))

const set = useData.setState
const get = useData.getState

/* ---------------- loading ---------------- */

export async function loadAll(): Promise<void> {
  const res = await call(() =>
    Promise.all([
      api.settings.get(),
      api.tasks.list(),
      api.events.list(),
      api.notes.list(),
      api.timer.get(),
      api.window.isFullScreen(),
      api.mini.isOpen(),
      api.subscriptions.list(),
      api.checkins.list(addDays(toISODate(new Date()), -CHECKIN_DAYS)),
      api.habits.list(),
      api.habits.checks(addDays(toISODate(new Date()), -CHECKIN_DAYS)),
      api.books.list(),
      api.expenses.list(),
      api.countdowns.list(),
      api.sync.status()
    ])
  )
  if (!res) {
    set({ ready: true })
    return
  }
  const [settings, tasks, events, notes, timer, fullscreen, miniOpen, subscriptions, checkins] = res
  const [, , , , , , , , , habits, habitChecks, books, expenses, countdowns, sync] = res
  set({
    settings,
    tasks,
    events,
    notes,
    timer,
    fullscreen,
    miniOpen,
    subscriptions,
    checkins,
    habits,
    habitChecks,
    books,
    expenses,
    countdowns,
    sync,
    ready: true
  })
  await refreshFocusToday()
}

export async function refreshFocusToday(): Promise<void> {
  const list = await call(() => api.focus.list(startOfDayIso(new Date())))
  if (list) set({ focusToday: list.filter((s) => s.mode === 'focus' && s.completed).length })
}

/* ---------------- settings ---------------- */

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const prev = get().settings
  set({ settings: { ...prev, ...patch } }) // apply instantly
  const next = await call(() => api.settings.set(patch), { save: true })
  if (next) set({ settings: next })
  else set({ settings: prev })
}

/* ---------------- tasks ---------------- */

const replaceTask = (t: Task): void => set((s) => ({ tasks: s.tasks.map((x) => (x.id === t.id ? t : x)) }))

async function reloadTasks(): Promise<void> {
  const list = await call(() => api.tasks.list())
  if (list) set({ tasks: list })
}

export const tasks = {
  async create(input: TaskCreate): Promise<Task | undefined> {
    const t = await call(() => api.tasks.create(input), { save: true })
    if (t) set((s) => ({ tasks: [...s.tasks, t] }))
    return t
  },
  async update(id: number, patch: TaskUpdate): Promise<void> {
    const before = get().tasks.find((t) => t.id === id)
    if (before) replaceTask({ ...before, ...patch }) // optimistic
    const t = await call(() => api.tasks.update(id, patch), { save: true })
    if (t) replaceTask(t)
    else if (before) replaceTask(before)
  },
  async toggle(task: Task): Promise<void> {
    if (task.done || !task.rrule) return tasks.update(task.id, { done: !task.done })
    // A repeating task moves to its next date (and its subtasks are unticked) instead of being done.
    const before = [task, ...get().tasks.filter((t) => t.parent_id === task.id)]
    const t = await call(() => api.tasks.update(task.id, { done: true }), { save: true })
    if (!t) return
    await reloadTasks()
    if (t.done) return // no further date: it is simply done
    const { t: tr, fmt } = getI18n()
    showToast(
      tr('toast.taskRepeats', { date: fmt.relativeDay(t.due_date ?? toISODate(new Date()), toISODate(new Date())) }),
      {
        undo: () => {
          void call(() => api.tasks.undoRepeat(before), { save: true }).then((r) => r && reloadTasks())
        }
      }
    )
  },
  async remove(task: Task): Promise<void> {
    const removed = await call(() => api.tasks.remove(task.id), { save: true })
    if (removed === undefined || removed.length === 0) return
    const ids = new Set(removed.map((t) => t.id))
    set((s) => ({ tasks: s.tasks.filter((t) => !ids.has(t.id)) }))
    const { t, tn } = getI18n()
    const message =
      removed.length > 1
        ? tn('toast.deletedWithSubtasks', removed.length - 1, { title: truncate(task.title) })
        : t('toast.deleted', { title: truncate(task.title) })
    showToast(message, { undo: () => void tasks.restore(removed) })
  },
  async restore(list: Task[]): Promise<void> {
    const restored = await call(() => api.tasks.restore(list), { save: true })
    if (!restored) return
    const ids = new Set(restored.map((t) => t.id))
    set((s) => ({ tasks: [...s.tasks.filter((t) => !ids.has(t.id)), ...restored] }))
  },
  async clearCompleted(): Promise<void> {
    const removed = await call(() => api.tasks.clearCompleted(), { save: true })
    if (!removed || removed.length === 0) return
    const ids = new Set(removed.map((t) => t.id))
    set((s) => ({ tasks: s.tasks.filter((t) => !ids.has(t.id)) }))
    showToast(getI18n().tn('toast.cleared', removed.length), {
      undo: () => void tasks.restore(removed)
    })
  }
}

/* ---------------- events ---------------- */

export const events = {
  async create(input: EventCreate): Promise<CalendarEvent | undefined> {
    const e = await call(() => api.events.create(input), { save: true })
    if (e) set((s) => ({ events: [...s.events, e] }))
    return e
  },
  /** Edits a non-repeating event, or one occurrence / the following / all occurrences of a repeating one. */
  async updateOccurrence(id: number, date: string, scope: EditScope, patch: EventUpdate): Promise<boolean> {
    const list = await call(() => api.events.updateOccurrence(id, date, scope, patch), { save: true })
    if (list) set({ events: list })
    return !!list
  },
  async removeOccurrence(ev: CalendarEvent, date: string, scope: EditScope): Promise<void> {
    const res = await call(() => api.events.removeOccurrence(ev.id, date, scope), { save: true })
    if (!res) return
    set({ events: res.events })
    const { before } = res
    if (!before) return
    const { t } = getI18n()
    const title = truncate(ev.title)
    const message = ev.rrule
      ? t('toast.occurrenceDeleted', { title, scope: t(`scope.${scope}`).toLowerCase() })
      : t('toast.deleted', { title })
    showToast(message, { undo: () => void events.restore([before]) })
  },
  async restore(list: CalendarEvent[]): Promise<void> {
    const restored = await call(() => api.events.restore(list), { save: true })
    if (!restored) return
    const ids = new Set(restored.map((e) => e.id))
    set((s) => ({ events: [...s.events.filter((e) => !ids.has(e.id)), ...restored] }))
  },
  async importIcs(): Promise<void> {
    const res = await call(() => api.events.importIcs(), { save: true })
    if (!res || res.canceled) return
    const list = await call(() => api.events.list())
    if (list) set({ events: list })
    showToast(getI18n().t('toast.icsImported', { added: res.added, updated: res.updated, skipped: res.skipped }))
  },
  async exportIcs(): Promise<void> {
    const res = await call(() => api.events.exportIcs())
    if (res && !res.canceled && res.path) showToast(getI18n().t('toast.icsExported', { path: res.path }))
  }
}

/* ---------------- check-ins ---------------- */

const CHECKIN_DAYS = 400
const sameOccurrence = (c: EventCheckin, eventId: number, date: string): boolean =>
  c.event_id === eventId && c.date === date

export const checkins = {
  /** Answers "was it completed?" for one occurrence (null clears the answer). Applied instantly. */
  async set(ev: CalendarEvent, date: string, status: CheckinStatus | null): Promise<void> {
    const prev = get().checkins
    const others = prev.filter((c) => !sameOccurrence(c, ev.id, date))
    const optimistic: EventCheckin[] = status
      ? [...others, { event_id: ev.id, date, title: ev.title, status, updated_at: new Date().toISOString() }]
      : others
    set({ checkins: optimistic })
    const res = await call(() => api.checkins.set(ev.id, date, status), { save: true })
    if (res === undefined) set({ checkins: prev })
    else
      set((s) => ({ checkins: [...s.checkins.filter((c) => !sameOccurrence(c, ev.id, date)), ...(res ? [res] : [])] }))
  }
}

export function checkinOf(list: readonly EventCheckin[], eventId: number, date: string): EventCheckin | undefined {
  return list.find((c) => sameOccurrence(c, eventId, date))
}

/* ---------------- linked calendars ---------------- */

async function reloadEvents(): Promise<void> {
  const res = await call(() => Promise.all([api.events.list(), api.subscriptions.list()]))
  if (res) set({ events: res[0], subscriptions: res[1] })
}

export const subscriptions = {
  /** Links a calendar. Main downloads it first, so a wrong address fails here with an error toast. */
  async add(name: string, url: string): Promise<boolean> {
    const sub = await call(() => api.subscriptions.add({ name, url }), { save: true })
    if (!sub) return false
    await reloadEvents()
    showToast(getI18n().tn('toast.subAdded', sub.event_count, { name: truncate(sub.name) }))
    return true
  },
  async remove(sub: Subscription): Promise<void> {
    const ok = await call(() => api.subscriptions.remove(sub.id).then(() => true), { save: true })
    if (!ok) return
    await reloadEvents()
    showToast(getI18n().t('toast.subRemoved', { name: truncate(sub.name) }))
  },
  async sync(id: number | null): Promise<void> {
    const list = await call(() => api.subscriptions.sync(id))
    if (!list) return
    await reloadEvents()
    if (list.every((s) => !s.last_error)) showToast(getI18n().t('toast.subSynced'))
  }
}

/* ---------------- notes ---------------- */

const sortNotes = (list: Note[]): Note[] =>
  [...list].sort((a, b) =>
    a.pinned !== b.pinned
      ? a.pinned
        ? -1
        : 1
      : a.updated_at === b.updated_at
        ? b.id - a.id
        : a.updated_at < b.updated_at
          ? 1
          : -1
  )

export const notes = {
  async create(): Promise<Note | undefined> {
    const n = await call(() => api.notes.create({}), { save: true })
    if (n) set((s) => ({ notes: sortNotes([n, ...s.notes]) }))
    return n
  },
  async update(id: number, patch: NoteUpdate): Promise<Note | undefined> {
    const n = await call(() => api.notes.update(id, patch), { save: true })
    if (n) set((s) => ({ notes: sortNotes(s.notes.map((x) => (x.id === id ? n : x))) }))
    return n
  },
  async remove(note: Note): Promise<boolean> {
    const removed = await call(() => api.notes.remove(note.id), { save: true })
    if (removed === undefined) return false
    set((s) => ({ notes: s.notes.filter((n) => n.id !== note.id) }))
    const { t } = getI18n()
    showToast(t('toast.deleted', { title: truncate(note.title || t('common.untitled')) }), {
      undo: () => void notes.restore([note])
    })
    return true
  },
  async restore(list: Note[]): Promise<void> {
    const restored = await call(() => api.notes.restore(list), { save: true })
    if (!restored) return
    const ids = new Set(restored.map((n) => n.id))
    set((s) => ({ notes: sortNotes([...s.notes.filter((n) => !ids.has(n.id)), ...restored]) }))
  }
}

/* ---------------- timer ---------------- */

const applyTimer = (t: TimerState | undefined): void => {
  if (t) set({ timer: t })
}

export const timer = {
  toggle: async () => applyTimer(await call(() => api.timer.toggle())),
  reset: async () => applyTimer(await call(() => api.timer.reset())),
  skip: async () => applyTimer(await call(() => api.timer.skip())),
  setMode: async (mode: FocusMode) => applyTimer(await call(() => api.timer.setMode(mode))),
  setTask: async (taskId: number | null) => applyTimer(await call(() => api.timer.setTask(taskId)))
}

/* ---------------- habits ---------------- */

const sameCheck = (c: HabitCheck, id: number, date: string): boolean => c.habit_id === id && c.date === date

export const habits = {
  async create(title: string): Promise<boolean> {
    const h = await call(() => api.habits.create(title), { save: true })
    if (h) set((s) => ({ habits: [...s.habits, h] }))
    return !!h
  },
  async rename(id: number, title: string): Promise<void> {
    const h = await call(() => api.habits.rename(id, title), { save: true })
    if (h) set((s) => ({ habits: s.habits.map((x) => (x.id === id ? h : x)) }))
  },
  async remove(habit: Habit): Promise<void> {
    const bundle = await call(() => api.habits.remove(habit.id), { save: true })
    if (!bundle) return
    set((s) => ({
      habits: s.habits.filter((h) => h.id !== habit.id),
      habitChecks: s.habitChecks.filter((c) => c.habit_id !== habit.id)
    }))
    showToast(getI18n().t('toast.deleted', { title: truncate(habit.title) }), {
      undo: () => {
        void call(() => api.habits.restore(bundle), { save: true }).then(async (h) => {
          if (!h) return
          const checks = await call(() => api.habits.checks(addDays(toISODate(new Date()), -CHECKIN_DAYS)))
          set((s) => ({
            habits: [...s.habits, h].sort((a, b) => a.id - b.id),
            ...(checks ? { habitChecks: checks } : {})
          }))
        })
      }
    })
  },
  /** Ticks a habit on a day, or unticks it. Applied instantly. */
  async set(id: number, date: string, done: boolean): Promise<void> {
    const prev = get().habitChecks
    const others = prev.filter((c) => !sameCheck(c, id, date))
    set({ habitChecks: done ? [...others, { habit_id: id, date }] : others })
    const ok = await call(() => api.habits.set(id, date, done).then(() => true), { save: true })
    if (!ok) set({ habitChecks: prev })
  }
}

/* ---------------- reading list ---------------- */

export const books = {
  async create(input: BookCreate): Promise<boolean> {
    const b = await call(() => api.books.create(input), { save: true })
    if (b) set((s) => ({ books: [b, ...s.books] }))
    return !!b
  },
  async update(id: number, patch: BookUpdate): Promise<Book | undefined> {
    const b = await call(() => api.books.update(id, patch), { save: true })
    if (b) set((s) => ({ books: [b, ...s.books.filter((x) => x.id !== id)] }))
    return b
  },
  /**
   * Opens a file dialog for a PDF. Without a book, adds the PDF as a new book; with one, links it
   * (or finds a moved file again). Returns the book, or undefined if nothing was chosen.
   */
  async openPdf(bookId: number | null): Promise<Book | undefined> {
    const b = await call(() => api.books.openPdf(bookId), { save: true })
    if (b) set((s) => ({ books: [b, ...s.books.filter((x) => x.id !== b.id)] }))
    return b ?? undefined
  },
  async unlinkPdf(bookId: number): Promise<void> {
    const b = await call(() => api.books.unlinkPdf(bookId), { save: true })
    if (b) set((s) => ({ books: s.books.map((x) => (x.id === b.id ? b : x)) }))
  },
  /** Saves the page the reader is on without moving the book to the top of the list. */
  async setPage(id: number, page: number): Promise<void> {
    const b = await call(() => api.books.update(id, { current_page: page }))
    if (b) set((s) => ({ books: s.books.map((x) => (x.id === b.id ? b : x)) }))
  },
  async remove(book: Book): Promise<void> {
    const removed = await call(() => api.books.remove(book.id), { save: true })
    if (!removed) return
    set((s) => ({ books: s.books.filter((b) => b.id !== book.id) }))
    showToast(getI18n().t('toast.deleted', { title: truncate(book.title) }), {
      undo: () => {
        void call(() => api.books.restore([removed]), { save: true }).then((r) => {
          if (r) set((s) => ({ books: [...s.books, ...r].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)) }))
        })
      }
    })
  }
}

/* ---------------- expenses ---------------- */

const sortExpenses = (list: Expense[]): Expense[] =>
  [...list].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1))

export const expenses = {
  async create(input: ExpenseCreate): Promise<boolean> {
    const e = await call(() => api.expenses.create(input), { save: true })
    if (e) set((s) => ({ expenses: sortExpenses([e, ...s.expenses]) }))
    return !!e
  },
  async remove(expense: Expense, label: string): Promise<void> {
    const removed = await call(() => api.expenses.remove(expense.id), { save: true })
    if (!removed) return
    set((s) => ({ expenses: s.expenses.filter((e) => e.id !== expense.id) }))
    showToast(getI18n().t('toast.deleted', { title: truncate(label) }), {
      undo: () => {
        void call(() => api.expenses.restore([removed]), { save: true }).then((r) => {
          if (r) set((s) => ({ expenses: sortExpenses([...s.expenses, ...r]) }))
        })
      }
    })
  }
}

/* ---------------- countdowns ---------------- */

const sortCountdowns = (list: Countdown[]): Countdown[] =>
  [...list].sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))

export const countdowns = {
  async create(input: CountdownCreate): Promise<boolean> {
    const c = await call(() => api.countdowns.create(input), { save: true })
    if (c) set((s) => ({ countdowns: sortCountdowns([...s.countdowns, c]) }))
    return !!c
  },
  async update(id: number, patch: CountdownUpdate): Promise<void> {
    const c = await call(() => api.countdowns.update(id, patch), { save: true })
    if (c) set((s) => ({ countdowns: sortCountdowns(s.countdowns.map((x) => (x.id === id ? c : x))) }))
  },
  async remove(c: Countdown): Promise<void> {
    const removed = await call(() => api.countdowns.remove(c.id), { save: true })
    if (!removed) return
    set((s) => ({ countdowns: s.countdowns.filter((x) => x.id !== c.id) }))
    showToast(getI18n().t('toast.deleted', { title: truncate(c.title) }), {
      undo: () => {
        void call(() => api.countdowns.restore([removed]), { save: true }).then((r) => {
          if (r) set((s) => ({ countdowns: sortCountdowns([...s.countdowns, ...r]) }))
        })
      }
    })
  }
}

/* ---------------- sync folder ---------------- */

export const sync = {
  async choose(): Promise<void> {
    const st = await call(() => api.sync.choose())
    if (st) set({ sync: st })
  },
  async now(): Promise<void> {
    const st = await call(() => api.sync.now())
    if (!st) return
    set({ sync: st })
    if (!st.last_error) showToast(getI18n().t('toast.synced'))
  },
  async stop(): Promise<void> {
    const st = await call(() => api.sync.stop())
    if (st) set({ sync: st })
  }
}

export function setSyncState(st: SyncStatus): void {
  set({ sync: st })
}

export function setTimerState(t: TimerState): void {
  set({ timer: t })
}

export function setFullscreenState(on: boolean): void {
  set({ fullscreen: on })
}

export function setMiniOpen(on: boolean): void {
  set({ miniOpen: on })
}

/** Settings changed in another window (or by an import / reset in main). */
export function setSettingsState(settings: Settings): void {
  set({ settings })
}

function truncate(s: string, n = 32): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
