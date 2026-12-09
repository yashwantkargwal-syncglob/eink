import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runMigrations } from '../src/main/db/migrations'
import { createRepos, type Repos } from '../src/main/db/repos'
import { FocusTimer } from '../src/main/timer'

let repos: Repos
let now = 1_700_000_000_000
const clock = (): number => now

beforeEach(() => {
  vi.useFakeTimers()
  now = 1_700_000_000_000
  const db = new Database(':memory:')
  runMigrations(db)
  repos = createRepos(db)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('FocusTimer', () => {
  it('starts idle with the focus length from settings', () => {
    repos.settings.set({ focusMinutes: 50 })
    const t = new FocusTimer(repos, clock)
    expect(t.get()).toMatchObject({ mode: 'focus', status: 'idle', remainingMs: 50 * 60_000 })
    t.dispose()
  })

  it('pauses and resumes based on the end timestamp', () => {
    const t = new FocusTimer(repos, clock)
    const s = t.start()
    expect(s.endsAt).toBe(now + 25 * 60_000)
    now += 10 * 60_000
    const p = t.pause()
    expect(p).toMatchObject({ status: 'paused', remainingMs: 15 * 60_000, endsAt: null })
    now += 60 * 60_000 // time passes while paused
    const r = t.start()
    expect(r.endsAt).toBe(now + 15 * 60_000)
    t.dispose()
  })

  it('records a completed session and moves to a short break when time is up', () => {
    const t = new FocusTimer(repos, clock)
    const finished = vi.fn()
    t.on('finished', finished)
    t.start()
    now += 25 * 60_000
    vi.advanceTimersByTime(25 * 60_000)
    expect(finished).toHaveBeenCalledWith({ mode: 'focus', next: 'short' })
    expect(t.get()).toMatchObject({ mode: 'short', status: 'idle', cycleCount: 1 })
    const sessions = repos.focus.all()
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ mode: 'focus', completed: true })
    t.dispose()
  })

  it('gives a long break after four focus sessions, then resets the cycle', () => {
    const t = new FocusTimer(repos, clock)
    const runOut = (): void => {
      t.start()
      const ms = t.get().endsAt! - now
      now += ms
      vi.advanceTimersByTime(ms)
    }
    for (let i = 0; i < 4; i++) {
      runOut() // focus
      if (i < 3) {
        expect(t.get().mode).toBe('short')
        runOut() // short break
      }
    }
    expect(t.get()).toMatchObject({ mode: 'long', cycleCount: 4, durationMs: 15 * 60_000 })
    runOut()
    expect(t.get()).toMatchObject({ mode: 'focus', cycleCount: 0 })
    t.dispose()
  })

  it('survives a restart while running (state is persisted)', () => {
    const a = new FocusTimer(repos, clock)
    a.start()
    a.dispose()
    now += 5 * 60_000
    const b = new FocusTimer(repos, clock)
    expect(b.get().status).toBe('running')
    b.dispose()
  })

  it('completes silently if the session ended while the app was closed', () => {
    const a = new FocusTimer(repos, clock)
    a.start()
    a.dispose()
    now += 60 * 60_000
    const b = new FocusTimer(repos, clock)
    expect(b.get()).toMatchObject({ mode: 'short', status: 'idle' })
    expect(repos.focus.all()[0].completed).toBe(true)
    b.dispose()
  })

  it('records an abandoned session on reset and skip moves on without counting', () => {
    const t = new FocusTimer(repos, clock)
    t.start()
    now += 60_000
    t.reset()
    expect(repos.focus.all()[0]).toMatchObject({ completed: false })
    const s = t.skip()
    expect(s).toMatchObject({ mode: 'short', cycleCount: 0 })
    t.dispose()
  })
})
