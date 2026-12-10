import { useEffect, useMemo, useRef, useState } from 'react'
import { filterTasks, sortTasks, type TaskFilter } from '@shared/tasks'
import type { Priority, Task } from '@shared/types'
import { Checkbox, EmptyState, PriorityBars, Segmented } from '../components/Controls'
import { SearchIcon, TrashIcon } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { tasks as actions, useData } from '../store/data'
import { useUi } from '../store/ui'

function AddTaskRow({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }): React.JSX.Element {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>(2)
  const [due, setDue] = useState('')
  const { t } = useI18n()

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    const created = await actions.create({ title: text, priority, due_date: due || null })
    if (created) {
      setTitle('')
      setDue('')
      setPriority(2)
      inputRef.current?.focus()
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex gap-2" aria-label={t('tasks.addLabel')}>
      <input
        ref={inputRef}
        className="field flex-1 text-lg"
        placeholder={t('tasks.placeholder')}
        aria-label={t('tasks.titleLabel')}
        value={title}
        maxLength={500}
        onChange={(e) => setTitle(e.target.value)}
      />
      <select
        className="field w-36 font-sans text-sm"
        aria-label={t('tasks.priority')}
        value={priority}
        onChange={(e) => setPriority(Number(e.target.value) as Priority)}
      >
        <option value={3}>{t('priority.high')}</option>
        <option value={2}>{t('priority.medium')}</option>
        <option value={1}>{t('priority.low')}</option>
      </select>
      <input
        type="date"
        className="field w-44 font-sans text-sm"
        aria-label={t('tasks.dueLabel')}
        value={due}
        onChange={(e) => setDue(e.target.value)}
      />
      <button type="submit" className="btn btn-primary px-6" disabled={!title.trim()}>
        {t('common.add')}
      </button>
    </form>
  )
}

function TaskRow({ task, today }: { task: Task; today: string }): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.title)
  const { t, fmt } = useI18n()
  const due = fmt.due(task.due_date, task.done, today)

  const save = (): void => {
    const text = draft.trim()
    setEditing(false)
    if (text && text !== task.title) void actions.update(task.id, { title: text })
    else setDraft(task.title)
  }

  return (
    <li className="flex min-h-14 items-center gap-2 border-b-2 border-gray-1 pe-1" data-testid="task-row">
      <Checkbox
        checked={task.done}
        onChange={() => void actions.toggle(task)}
        label={t(task.done ? 'task.markNotDone' : 'task.markDone', { title: task.title })}
      />
      <div className="min-w-0 flex-1">
        {editing ? (
          <input
            autoFocus
            className="field h-11 w-full"
            aria-label={t('tasks.editLabel')}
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
            className={`block min-h-11 w-full cursor-text truncate px-1 text-start text-[1.0625rem] hover:bg-gray-1 ${
              task.done ? 'text-gray-2 line-through' : ''
            }`}
            title={t('tasks.clickToEdit')}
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
        aria-label={t('tasks.deleteAria', { title: task.title })}
        title={t('common.delete')}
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
  const { t } = useI18n()
  const filters = [
    { value: 'all', label: t('tasks.filterAll') },
    { value: 'active', label: t('tasks.filterActive') },
    { value: 'done', label: t('tasks.filterDone') }
  ] as const

  // Honour "N" (new task) and Ctrl/Cmd+F (search) from anywhere in the app.
  useEffect(() => {
    if (!focusRequest) return
    const el = focusRequest.target === 'task-search' ? searchRef.current : inputRef.current
    el?.focus()
    if (focusRequest.target === 'task-search') el?.select()
    useUi.setState({ focusRequest: null })
  }, [focusRequest])

  const visible = useMemo(() => sortTasks(filterTasks(all, filter, query)), [all, filter, query])
  const left = all.filter((x) => !x.done).length
  const done = all.length - left

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 px-10 py-8" data-testid="tasks-page">
      <AddTaskRow inputRef={inputRef} />

      <div className="flex items-center justify-between gap-4">
        <Segmented label={t('tasks.filterLabel')} value={filter} options={filters} onChange={setFilter} size="sm" />
        <label className="relative flex w-72 items-center">
          <span className="sr-only">{t('tasks.searchLabel')}</span>
          <SearchIcon size={18} className="pointer-events-none absolute start-3 text-gray-2" />
          <input
            ref={searchRef}
            type="search"
            className="field h-9 min-h-9 w-full ps-9 font-sans text-sm"
            placeholder={t('tasks.searchPlaceholder')}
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
              ? t('tasks.emptyTitle')
              : query
                ? t('tasks.noMatchTitle')
                : filter === 'done'
                  ? t('tasks.noneDoneTitle')
                  : t('tasks.allClearTitle')
          }
        >
          {all.length === 0
            ? t('tasks.emptyHint')
            : query
              ? t('tasks.noMatchHint', { query })
              : filter === 'done'
                ? t('tasks.noneDoneHint')
                : t('tasks.allClearHint')}
        </EmptyState>
      ) : (
        <ul className="border-t-2 border-ink" aria-label={t('tasks.listLabel')}>
          {visible.map((task) => (
            <TaskRow key={task.id} task={task} today={today} />
          ))}
        </ul>
      )}

      <footer className="flex min-h-11 items-center justify-between border-t-2 border-ink pt-3 font-sans text-sm">
        <span className="tnum text-gray-3">{t('tasks.summary', { left, done })}</span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={done === 0}
          onClick={() => void actions.clearCompleted()}
        >
          {t('tasks.clearCompleted')}
        </button>
      </footer>
    </div>
  )
}
