import { useEffect, useState } from 'react'
import { toISODate } from '@shared/date'

/**
 * Current time, updated exactly on each new second or minute boundary.
 * Only the component that calls this re-renders.
 */
export function useNow(unit: 'second' | 'minute'): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const step = unit === 'second' ? 1000 : 60_000
    let handle = 0
    const tick = (): void => {
      const d = new Date()
      setNow(d)
      handle = window.setTimeout(tick, step - (d.getTime() % step) + 5)
    }
    tick()
    return () => window.clearTimeout(handle)
  }, [unit])
  return now
}

/** Today's ISO date; changes at local midnight. */
export function useToday(): string {
  const [today, setToday] = useState(() => toISODate(new Date()))
  useEffect(() => {
    let handle = 0
    const schedule = (): void => {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
      handle = window.setTimeout(() => {
        setToday(toISODate(new Date()))
        schedule()
      }, next.getTime() - now.getTime())
    }
    schedule()
    // After sleep the timeout may be late; re-check when the window regains focus.
    const onFocus = (): void => setToday(toISODate(new Date()))
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(handle)
      window.removeEventListener('focus', onFocus)
    }
  }, [])
  return today
}

/** Remaining ms of the focus timer, ticking every second while it runs. */
export function useCountdown(endsAt: number | null, fallbackMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (endsAt === null) return
    let handle = 0
    const tick = (): void => {
      const t = Date.now()
      setNow(t)
      const remaining = endsAt - t
      if (remaining <= 0) return
      // Wake just after the next whole-second boundary of the remaining time.
      handle = window.setTimeout(tick, (remaining % 1000) + 10)
    }
    tick()
    return () => window.clearTimeout(handle)
  }, [endsAt])
  return endsAt === null ? fallbackMs : Math.max(0, endsAt - now)
}
