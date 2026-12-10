import { EventEmitter } from 'node:events'
import type { FocusMode, Settings, TimerFinished, TimerState } from '@shared/types'
import type { Repos } from './db'

const STORAGE_KEY = '__timer'
const MAX_TIMEOUT = 2_147_000_000

export function durationFor(mode: FocusMode, s: Pick<Settings, 'focusMinutes' | 'shortBreakMinutes'>): number {
  const min = mode === 'focus' ? s.focusMinutes : mode === 'short' ? s.shortBreakMinutes : s.shortBreakMinutes * 3
  return min * 60_000
}

interface TimerEvents {
  state: [TimerState]
  finished: [TimerFinished]
}

/**
 * The focus timer lives in the main process so it survives page switches and window reloads.
 * It is driven by an absolute end timestamp, so it stays accurate even if timers are throttled.
 */
export class FocusTimer extends EventEmitter<TimerEvents> {
  private state: TimerState
  private handle: NodeJS.Timeout | null = null

  constructor(
    private readonly repos: Repos,
    private readonly now: () => number = Date.now
  ) {
    super()
    this.state = this.idleState('focus', 0, null)
    const saved = repos.settings.getRaw<TimerState>(STORAGE_KEY)
    if (saved && isTimerState(saved)) {
      // Saved by a version without tasks: no task.
      this.state = { ...saved, taskId: saved.taskId ?? null }
      if (saved.status === 'running' && saved.endsAt !== null && saved.endsAt <= this.now()) {
        // Ended while the app was closed: record it, but do not notify.
        this.complete(false)
      } else if (saved.status === 'idle') {
        this.state = this.idleState(saved.mode, saved.cycleCount, this.state.taskId)
      }
    }
    this.schedule()
  }

  get(): TimerState {
    return { ...this.state }
  }

  toggle(): TimerState {
    return this.state.status === 'running' ? this.pause() : this.start()
  }

  start(): TimerState {
    const s = this.state
    if (s.status === 'running') return this.get()
    const t = this.now()
    this.state = {
      ...s,
      status: 'running',
      endsAt: t + s.remainingMs,
      startedAt: s.startedAt ?? new Date(t).toISOString()
    }
    return this.commit()
  }

  pause(): TimerState {
    const s = this.state
    if (s.status !== 'running' || s.endsAt === null) return this.get()
    this.state = { ...s, status: 'paused', remainingMs: Math.max(0, s.endsAt - this.now()), endsAt: null }
    return this.commit()
  }

  reset(): TimerState {
    this.recordAbandoned()
    this.state = this.idleState(this.state.mode, this.state.cycleCount)
    return this.commit()
  }

  skip(): TimerState {
    this.recordAbandoned()
    const { mode, cycleCount } = this.state
    const next: FocusMode = mode === 'focus' ? ((cycleCount + 1) % 4 === 0 ? 'long' : 'short') : 'focus'
    this.state = this.idleState(next, mode === 'long' ? 0 : cycleCount)
    return this.commit()
  }

  setMode(mode: FocusMode): TimerState {
    if (mode === this.state.mode && this.state.status === 'idle') return this.get()
    this.recordAbandoned()
    this.state = this.idleState(mode, this.state.cycleCount)
    return this.commit()
  }

  /** Chooses the task the focus sessions are spent on. It stays chosen until changed. */
  setTask(taskId: number | null): TimerState {
    if (taskId === this.state.taskId) return this.get()
    this.state = { ...this.state, taskId }
    return this.commit()
  }

  /** Forgets the task if it was deleted. */
  taskRemoved(taskIds: readonly number[]): void {
    if (this.state.taskId !== null && taskIds.includes(this.state.taskId)) this.setTask(null)
  }

  /** Call when focus/break lengths change in settings. Only an idle timer picks up the new length. */
  settingsChanged(): void {
    if (this.state.status !== 'idle') return
    this.state = this.idleState(this.state.mode, this.state.cycleCount)
    this.commit()
  }

  /** Re-arm the timeout, e.g. after the system wakes from sleep. */
  resync(): void {
    if (this.state.status === 'running' && this.state.endsAt !== null && this.state.endsAt <= this.now()) {
      this.complete(true)
    } else {
      this.schedule()
    }
  }

  dispose(): void {
    if (this.handle) clearTimeout(this.handle)
    this.handle = null
    this.removeAllListeners()
  }

  /* ---------------- internals ---------------- */

  private idleState(mode: FocusMode, cycleCount: number, taskId: number | null = this.state.taskId): TimerState {
    const durationMs = durationFor(mode, this.repos.settings.getAll())
    return {
      mode,
      status: 'idle',
      endsAt: null,
      remainingMs: durationMs,
      durationMs,
      cycleCount,
      startedAt: null,
      taskId
    }
  }

  /** The task a focus session counts towards (breaks count towards none). */
  private sessionTask(): { task_id: number | null; task_title: string | null } {
    const s = this.state
    const task = s.mode === 'focus' && s.taskId !== null ? this.repos.tasks.get(s.taskId) : null
    return task ? { task_id: task.id, task_title: task.title } : { task_id: null, task_title: null }
  }

  private complete(notify: boolean): void {
    const s = this.state
    const endedAt = s.endsAt ?? this.now()
    this.repos.focus.add({
      mode: s.mode,
      started_at: s.startedAt ?? new Date(endedAt - s.durationMs).toISOString(),
      ended_at: new Date(endedAt).toISOString(),
      completed: true,
      ...this.sessionTask()
    })
    let cycle = s.cycleCount
    let next: FocusMode
    if (s.mode === 'focus') {
      cycle += 1
      next = cycle % 4 === 0 ? 'long' : 'short'
    } else {
      if (s.mode === 'long') cycle = 0
      next = 'focus'
    }
    this.state = this.idleState(next, cycle)
    this.commit()
    if (notify) this.emit('finished', { mode: s.mode, next })
  }

  /** A session that was started but not finished is stored with completed = 0. */
  private recordAbandoned(): void {
    const s = this.state
    if (s.status === 'idle' || !s.startedAt) return
    this.repos.focus.add({
      mode: s.mode,
      started_at: s.startedAt,
      ended_at: new Date(this.now()).toISOString(),
      completed: false,
      ...this.sessionTask()
    })
  }

  private schedule(): void {
    if (this.handle) clearTimeout(this.handle)
    this.handle = null
    const s = this.state
    if (s.status !== 'running' || s.endsAt === null) return
    const delay = Math.min(Math.max(0, s.endsAt - this.now()), MAX_TIMEOUT)
    this.handle = setTimeout(() => this.resync(), delay)
  }

  private commit(): TimerState {
    this.repos.settings.setRaw(STORAGE_KEY, this.state)
    this.schedule()
    const out = this.get()
    this.emit('state', out)
    return out
  }
}

function isTimerState(v: unknown): v is TimerState {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    (o.mode === 'focus' || o.mode === 'short' || o.mode === 'long') &&
    (o.status === 'idle' || o.status === 'running' || o.status === 'paused') &&
    typeof o.remainingMs === 'number' &&
    typeof o.durationMs === 'number' &&
    typeof o.cycleCount === 'number' &&
    (o.endsAt === null || typeof o.endsAt === 'number') &&
    (o.startedAt === null || typeof o.startedAt === 'string') &&
    (o.taskId === undefined || o.taskId === null || typeof o.taskId === 'number')
  )
}
