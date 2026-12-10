import { presetRules } from '@shared/recurrence'

/** Repeat options for a task due on `date`: the same quick choices as events. */
export function taskRepeatOptions(
  describe: (rrule: string, date: string) => string,
  date: string,
  current: string | null
): { value: string; label: string }[] {
  const opts = presetRules(date).map((p) => ({ value: p.rrule, label: describe(p.rrule, date) }))
  if (current && !opts.some((o) => o.value === current)) opts.push({ value: current, label: describe(current, date) })
  return opts
}
