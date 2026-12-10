import { describe, expect, it } from 'vitest'
import { filterTasks, sortTasks, upNext } from '@shared/tasks'
import type { Priority, Task } from '@shared/types'

let seq = 0
function task(p: Partial<Task> & { title: string }): Task {
  seq += 1
  return {
    id: seq,
    done: false,
    priority: 2 as Priority,
    due_date: null,
    rrule: null,
    parent_id: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...p
  }
}

const today = '2026-12-09'

describe('sortTasks', () => {
  it('puts undone first, then priority high→low, then due date, undated last', () => {
    const list = [
      task({ title: 'done high', done: true, priority: 3 }),
      task({ title: 'low', priority: 1, due_date: '2026-12-01' }),
      task({ title: 'high late', priority: 3, due_date: '2026-12-20' }),
      task({ title: 'high no date', priority: 3 }),
      task({ title: 'high soon', priority: 3, due_date: '2026-12-10' }),
      task({ title: 'med', priority: 2, due_date: '2026-12-05' })
    ]
    expect(sortTasks(list).map((t) => t.title)).toEqual([
      'high soon',
      'high late',
      'high no date',
      'med',
      'low',
      'done high'
    ])
  })

  it('does not mutate its input', () => {
    const list = [task({ title: 'b', priority: 1 }), task({ title: 'a', priority: 3 })]
    const copy = [...list]
    sortTasks(list)
    expect(list).toEqual(copy)
  })
})

describe('upNext', () => {
  it('shows overdue tasks first, then by priority, and skips done tasks', () => {
    const list = [
      task({ title: 'high today', priority: 3, due_date: today }),
      task({ title: 'low overdue', priority: 1, due_date: '2026-12-01' }),
      task({ title: 'done', priority: 3, done: true }),
      task({ title: 'med', priority: 2 }),
      task({ title: 'high none', priority: 3 })
    ]
    expect(upNext(list, today).map((t) => t.title)).toEqual(['low overdue', 'high today', 'high none'])
  })
})

describe('filterTasks', () => {
  const list = [task({ title: 'Buy milk' }), task({ title: 'Call Bob', done: true }), task({ title: 'buy bread' })]
  it('filters by state', () => {
    expect(filterTasks(list, 'active', '')).toHaveLength(2)
    expect(filterTasks(list, 'done', '')).toHaveLength(1)
    expect(filterTasks(list, 'all', '')).toHaveLength(3)
  })
  it('searches case-insensitively', () => {
    expect(filterTasks(list, 'all', '  BUY ').map((t) => t.title)).toEqual(['Buy milk', 'buy bread'])
  })
})
