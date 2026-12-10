import { addDays, diffDays } from './date'
import { occurrenceDates, tryParseRRule } from './recurrence'
import type { Task } from './types'

/** Undone first, then priority (high first), then due date (earliest first, none last), then newest id. */
export function compareTasks(a: Task, b: Task): number {
  if (a.done !== b.done) return a.done ? 1 : -1
  if (a.priority !== b.priority) return b.priority - a.priority
  if (a.due_date !== b.due_date) {
    if (a.due_date === null) return 1
    if (b.due_date === null) return -1
    return a.due_date < b.due_date ? -1 : 1
  }
  return a.id - b.id
}

export function sortTasks(tasks: readonly Task[]): Task[] {
  return [...tasks].sort(compareTasks)
}

export function isOverdue(task: Task, today: string): boolean {
  return !task.done && task.due_date !== null && diffDays(today, task.due_date) < 0
}

/** The most important open tasks: overdue first, then high priority, then by due date. */
export function upNext(tasks: readonly Task[], today: string, limit = 3): Task[] {
  return tasks
    .filter((t) => !t.done && t.parent_id === null)
    .sort((a, b) => {
      const ao = isOverdue(a, today)
      const bo = isOverdue(b, today)
      if (ao !== bo) return ao ? -1 : 1
      return compareTasks(a, b)
    })
    .slice(0, limit)
}

/* ---------------- tags ---------------- */

const TAG_RE = /(^|\s)#([\p{L}\p{M}\p{N}_-]+)/gu

/** "#tags" written in a task title, lower-cased and without duplicates, in order. */
export function taskTags(title: string): string[] {
  const out: string[] = []
  for (const m of title.matchAll(TAG_RE)) {
    const tag = m[2]!.toLowerCase()
    if (!out.includes(tag)) out.push(tag)
  }
  return out
}

/** The title without its #tags (shown next to it as chips). Falls back to the full title. */
export function titleWithoutTags(title: string): string {
  const rest = title.replace(TAG_RE, '$1').replace(/\s+/g, ' ').trim()
  return rest || title
}

/* ---------------- filtering ---------------- */

export type TaskFilter = 'all' | 'active' | 'done'

function matches(t: Task, q: string, tag: string | null): boolean {
  if (tag && !taskTags(t.title).includes(tag)) return false
  if (!q) return true
  if (q.startsWith('#')) return taskTags(t.title).some((x) => x.startsWith(q.slice(1)))
  return t.title.toLowerCase().includes(q)
}

/**
 * Top-level tasks to show, for a filter, a search and an optional #tag. A parent is shown when it
 * or one of its subtasks matches the search or tag.
 */
export function filterTasks(
  tasks: readonly Task[],
  filter: TaskFilter,
  query: string,
  tag: string | null = null
): Task[] {
  const q = query.trim().toLowerCase()
  const children = childrenByParent(tasks)
  return tasks.filter((t) => {
    if (t.parent_id !== null) return false
    if (filter === 'active' && t.done) return false
    if (filter === 'done' && !t.done) return false
    if (!q && !tag) return true
    return matches(t, q, tag) || (children.get(t.id) ?? []).some((c) => matches(c, q, tag))
  })
}

/** Subtasks grouped by parent id, oldest first. */
export function childrenByParent(tasks: readonly Task[]): Map<number, Task[]> {
  const m = new Map<number, Task[]>()
  for (const t of tasks) {
    if (t.parent_id === null) continue
    const list = m.get(t.parent_id)
    if (list) list.push(t)
    else m.set(t.parent_id, [t])
  }
  for (const list of m.values()) list.sort((a, b) => a.id - b.id)
  return m
}

/** Every tag in use, most used first. */
export function allTags(tasks: readonly Task[]): string[] {
  const count = new Map<string, number>()
  for (const t of tasks) for (const tag of taskTags(t.title)) count.set(tag, (count.get(tag) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([tag]) => tag)
}

/* ---------------- repeating tasks ---------------- */

/**
 * The next due date of a repeating task that is ticked off on `today`: the first date of its rule
 * after both its current due date and today (an overdue weekly task moves to next week, not to a
 * date that has already passed). The rule is anchored at the current due date, so a COUNT limit is
 * not used. Null if the rule has no further date (UNTIL passed) or the task does not repeat.
 */
export function nextDueDate(task: Pick<Task, 'rrule' | 'due_date'>, today: string): string | null {
  const rule = tryParseRRule(task.rrule)
  if (!rule) return null
  const anchor = task.due_date ?? today
  const after = anchor > today ? anchor : today
  const { count: _ignored, ...open } = rule
  const next = occurrenceDates(anchor, open, addDays(after, 1), addDays(after, 800))
  return next[0] ?? null
}
