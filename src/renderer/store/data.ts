import { create } from 'zustand'
import { startOfDayIso } from '@shared/date'
import {
  DEFAULT_SETTINGS,
  type CalendarEvent,
  type EventCreate,
  type FocusMode,
  type Note,
  type NoteUpdate,
  type Settings,
  type Task,
  type TaskCreate,
  type TaskUpdate,
  type TimerState
} from '@shared/types'
import { api, call } from '../lib/api'
import { showToast } from './ui'

interface DataState {
  ready: boolean
  settings: Settings
  tasks: Task[]
  events: CalendarEvent[]
  notes: Note[]
  focusToday: number
  timer: TimerState
  fullscreen: boolean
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
  notes: [],
  focusToday: 0,
  timer: IDLE_TIMER,
  fullscreen: false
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
      api.window.isFullScreen()
    ])
  )
  if (!res) {
    set({ ready: true })
    return
  }
  const [settings, tasks, events, notes, timer, fullscreen] = res
  set({ settings, tasks, events, notes, timer, fullscreen, ready: true })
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
    showToast(`Deleted “${truncate(task.title)}”`, { undo: () => void tasks.restore([task]) })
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
    showToast(`Cleared ${removed.length} completed ${removed.length === 1 ? 'task' : 'tasks'}`, {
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
  async remove(ev: CalendarEvent): Promise<void> {
    const removed = await call(() => api.events.remove(ev.id), { save: true })
    if (removed === undefined) return
    set((s) => ({ events: s.events.filter((e) => e.id !== ev.id) }))
    showToast(`Deleted “${truncate(ev.title)}”`, { undo: () => void events.restore([ev]) })
  },
  async restore(list: CalendarEvent[]): Promise<void> {
    const restored = await call(() => api.events.restore(list), { save: true })
    if (!restored) return
    const ids = new Set(restored.map((e) => e.id))
    set((s) => ({ events: [...s.events.filter((e) => !ids.has(e.id)), ...restored] }))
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
    showToast(`Deleted “${truncate(note.title || 'Untitled')}”`, { undo: () => void notes.restore([note]) })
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

function truncate(s: string, n = 32): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
