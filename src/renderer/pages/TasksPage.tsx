import { useEffect, useMemo, useRef, useState } from 'react'
import { dueInfo } from '@shared/date'
import { filterTasks, sortTasks, type TaskFilter } from '@shared/tasks'
import type { Priority, Task } from '@shared/types'
import { Checkbox, EmptyState, PriorityBars, Segmented } from '../components/Controls'
import { SearchIcon, TrashIcon } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { tasks as actions, useData } from '../store/data'
import { useUi } from '../store/ui'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'done', label: 'Done' }
] as const

function AddTaskRow({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }): React.JSX.Element {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>(2)
  const [due, setDue] = useState('')

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    const created = await actions.create({ title: t, priority, due_date: due || null })
    if (created) {
      setTitle('')
      setDue('')
      setPriority(2)
      inputRef.current?.focus()
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex gap-2" aria-label="Add a task">
      <input
        ref={inputRef}
        className="field flex-1 text-lg"
        placeholder="Add a task…"
        aria-label="Task title"
        value={title}
        maxLength={500}
        onChange={(e) => setTitle(e.target.value)}
      />
      <select
        className="field w-32 font-sans text-sm"
        aria-label="Priority"
        value={priority}
        onChange={(e) => setPriority(Number(e.target.value) as Priority)}
      >
        <option value={3}>High</option>
        <option value={2}>Medium</option>
        <option value={1}>Low</option>
      </select>
      <input
        type="date"
        className="field w-44 font-sans text-sm"
        aria-label="Due date (optional)"
        value={due}
        onChange={(e) => setDue(e.target.value)}
      />
      <button type="submit" className="btn btn-primary px-6" disabled={!title.trim()}>
        Add
      </button>
    </form>
  )
}

function TaskRow({ task, today }: { task: Task; today: string }): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.title)
  const due = dueInfo(task.due_date, task.done, today)

  const save = (): void => {
    const t = draft.trim()
    setEditing(false)
    if (t && t !== task.title) void actions.update(task.id, { title: t })
    else setDraft(task.title)
  }

  return (
    <li className="flex min-h-14 items-center gap-2 border-b-2 border-gray-1 pr-1" data-testid="task-row">
      <Checkbox
        checked={task.done}
        onChange={() => void actions.toggle(task)}
        label={`Mark “${task.title}” ${task.done ? 'not done' : 'done'}`}
      />
      <div className="min-w-0 flex-1">
        {editing ? (
          <input
            autoFocus
            className="field h-11 w-full"
            aria-label="Edit task title"
            value={draft}
            maxLength={500}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                save()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setDraft(task.title)
                setEditing(false)
              }
            }}
          />
        ) : (
          <button
            type="button"
            className={`block min-h-11 w-full cursor-text truncate px-1 text-left text-[1.0625rem] hover:bg-gray-1 ${
              task.done ? 'text-gray-2 line-through' : ''
            }`}
            title="Click to edit"
            onClick={() => {
              setDraft(task.title)
              setEditing(true)
            }}
          >
            {task.title}
          </button>
        )}
      </div>
      {due && (
        <span
          className={`shrink-0 font-sans text-sm ${due.overdue ? 'font-bold underline underline-offset-2' : 'text-gray-3'}`}
        >
          {due.label}
        </span>
      )}
      <PriorityBars
        priority={task.priority}
        onCycle={() => void actions.update(task.id, { priority: ((task.priority % 3) + 1) as Priority })}
      />
      <button
        type="button"
        className="icon-btn"
        aria-label={`Delete “${task.title}”`}
        title="Delete"
        onClick={() => void actions.remove(task)}
      >
        <TrashIcon size={20} />
      </button>
    </li>
  )
}

export function TasksPage(): React.JSX.Element {
  const all = useData((s) => s.tasks)
  const today = useToday()
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const focusRequest = useUi((s) => s.focusRequest)

  // Honour "N" (new task) and Ctrl/Cmd+F (search) from anywhere in the app.
  useEffect(() => {
    if (!focusRequest) return
    const el = focusRequest.target === 'task-search' ? searchRef.current : inputRef.current
    el?.focus()
    if (focusRequest.target === 'task-search') el?.select()
    useUi.setState({ focusRequest: null })
  }, [focusRequest])

  const visible = useMemo(() => sortTasks(filterTasks(all, filter, query)), [all, filter, query])
  const left = all.filter((t) => !t.done).length
  const done = all.length - left

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 px-10 py-8" data-testid="tasks-page">
      <AddTaskRow inputRef={inputRef} />

      <div className="flex items-center justify-between gap-4">
        <Segmented label="Filter tasks" value={filter} options={FILTERS} onChange={setFilter} size="sm" />
        <label className="relative flex w-72 items-center">
          <span className="sr-only">Search tasks</span>
          <SearchIcon size={18} className="pointer-events-none absolute left-3 text-gray-2" />
          <input
            ref={searchRef}
            type="search"
            className="field h-9 min-h-9 w-full pl-9 font-sans text-sm"
            placeholder="Search  (Ctrl+F)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.stopPropagation()
                setQuery('')
              }
            }}
          />
        </label>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title={
            all.length === 0
              ? 'No tasks yet'
              : query
                ? 'No matching tasks'
                : filter === 'done'
                  ? 'Nothing done yet'
                  : 'All clear'
          }
        >
          {all.length === 0
            ? 'Type a task above and press Enter. Press N anywhere to come back here.'
            : query
              ? `Nothing matches “${query}”.`
              : filter === 'done'
                ? 'Ticked tasks will show up here.'
                : 'Every task is done.'}
        </EmptyState>
      ) : (
        <ul className="border-t-2 border-ink" aria-label="Tasks">
          {visible.map((t) => (
            <TaskRow key={t.id} task={t} today={today} />
          ))}
        </ul>
      )}

      <footer className="flex min-h-11 items-center justify-between border-t-2 border-ink pt-3 font-sans text-sm">
        <span className="tnum text-gray-3">
          {left} left · {done} done
        </span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={done === 0}
          onClick={() => void actions.clearCompleted()}
        >
          Clear completed
        </button>
      </footer>
    </div>
  )
}
