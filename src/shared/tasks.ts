import { diffDays } from './date'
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
    .filter((t) => !t.done)
    .sort((a, b) => {
      const ao = isOverdue(a, today)
      const bo = isOverdue(b, today)
      if (ao !== bo) return ao ? -1 : 1
      return compareTasks(a, b)
    })
    .slice(0, limit)
}

export type TaskFilter = 'all' | 'active' | 'done'

export function filterTasks(tasks: readonly Task[], filter: TaskFilter, query: string): Task[] {
  const q = query.trim().toLowerCase()
  return tasks.filter((t) => {
    if (filter === 'active' && t.done) return false
    if (filter === 'done' && !t.done) return false
    if (q && !t.title.toLowerCase().includes(q)) return false
    return true
  })
}
