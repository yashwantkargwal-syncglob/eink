/* Habit tracker numbers. Pure functions, unit-tested. */

import { addDays } from './date'
import type { HabitCheck } from './types'

/** The dates each habit was ticked off on. */
export function checksByHabit(checks: readonly HabitCheck[]): Map<number, Set<string>> {
  const m = new Map<number, Set<string>>()
  for (const c of checks) {
    const set = m.get(c.habit_id)
    if (set) set.add(c.date)
    else m.set(c.habit_id, new Set([c.date]))
  }
  return m
}

/**
 * Days in a row the habit was done, ending today. Today not being ticked yet does not break the
 * streak (the day is not over), so then it ends yesterday.
 */
export function habitStreak(dates: ReadonlySet<string> | undefined, today: string): number {
  if (!dates) return 0
  let day = dates.has(today) ? today : addDays(today, -1)
  let n = 0
  while (dates.has(day)) {
    n++
    day = addDays(day, -1)
  }
  return n
}

/** The longest run of consecutive days. */
export function bestStreak(dates: ReadonlySet<string> | undefined): number {
  if (!dates || dates.size === 0) return 0
  const sorted = [...dates].sort()
  let best = 1
  let run = 1
  for (let i = 1; i < sorted.length; i++) {
    run = addDays(sorted[i - 1]!, 1) === sorted[i] ? run + 1 : 1
    if (run > best) best = run
  }
  return best
}

/** The seven days ending on `last`, oldest first. */
export function weekEnding(last: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(last, i - 6))
}
