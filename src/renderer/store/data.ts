import { create } from 'zustand'
import { addDays, startOfDayIso, toISODate } from '@shared/date'
import {
  DEFAULT_SETTINGS,
  type CalendarEvent,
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
}

const IDLE_TIMER: TimerState = {
  mode: 'focus',
  status: 'idle',
  endsAt: null,
  remainingMs: 25 * 60_000,
  durationMs: 25 * 60_000,
  cycleCount: 0,
  startedAt: null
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
  miniOpen: false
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
      api.checkins.list(addDays(toISODate(new Date()), -CHECKIN_DAYS))
    ])
  )
  if (!res) {
    set({ ready: true })
    return
  }
  const [settings, tasks, events, notes, timer, fullscreen, miniOpen, subscriptions, checkins] = res
  set({ settings, tasks, events, notes, timer, fullscreen, miniOpen, subscriptions, checkins, ready: true })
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
  toggle(task: Task): Promise<void> {
    return tasks.update(task.id, { done: !task.done })
  },
  async remove(task: Task): Promise<void> {
    const removed = await call(() => api.tasks.remove(task.id), { save: true })
    if (removed === undefined) return
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== task.id) }))
    showToast(getI18n().t('toast.deleted', { title: truncate(task.title) }), { undo: () => void tasks.restore([task]) })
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
    set((s) => ({ tasks: s.tasks.filter((t) => !t.done) }))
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
  [...list].sort((a, b) => (a.updated_at === b.updated_at ? b.id - a.id : a.updated_at < b.updated_at ? 1 : -1))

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
  setMode: async (mode: FocusMode) => applyTimer(await call(() => api.timer.setMode(mode)))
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
