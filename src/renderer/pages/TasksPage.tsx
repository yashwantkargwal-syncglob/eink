import { useEffect, useMemo, useRef, useState } from 'react'
import { toISODate } from '@shared/date'
import {
  allTags,
  childrenByParent,
  filterTasks,
  sortTasks,
  taskTags,
  titleWithoutTags,
  type TaskFilter
} from '@shared/tasks'
import type { Priority, Task } from '@shared/types'
import { Checkbox, EmptyState, PriorityBars, Segmented } from '../components/Controls'
import { CloseIcon, FocusIcon, MoreIcon, RepeatIcon, SearchIcon, SubtaskIcon, TrashIcon } from '../components/Icons'
import { TaskDialog } from '../components/TaskDialog'
import { taskRepeatOptions } from '../lib/taskRepeat'
import { useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { tasks as actions, useData } from '../store/data'
import { useUi } from '../store/ui'

function AddTaskRow({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }): React.JSX.Element {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>(2)
  const [due, setDue] = useState('')
  const [repeat, setRepeat] = useState('')
  const i = useI18n()
  const { t } = i
  const base = due || toISODate(new Date())

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    // A repeating task starts today when no date is given.
    const created = await actions.create({
      title: text,
      priority,
      due_date: due || (repeat ? base : null),
      rrule: repeat || null
    })
    if (created) {
      setTitle('')
      setDue('')
      setRepeat('')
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
        onChange={(e) => {
          setDue(e.target.value)
          setRepeat('') // the choices depend on the date
        }}
      />
      <select
        className="field w-40 font-sans text-sm"
        aria-label={t('event.repeat')}
        title={t('event.repeat')}
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      >
        <option value="">{t('repeat.none')}</option>
        {taskRepeatOptions(i.describe, base, null).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-primary px-6" disabled={!title.trim()}>
        {t('common.add')}
      </button>
    </form>
  )
}

/** The title, editable on click. #tags are shown as chips next to it. */
function TaskTitle({
  task,
  onTag,
  small = false
}: {
  task: Task
  onTag: (tag: string) => void
  small?: boolean
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.title)
  const { t } = useI18n()
  const tags = taskTags(task.title)

  const save = (): void => {
    const text = draft.trim()
    setEditing(false)
    if (text && text !== task.title) void actions.update(task.id, { title: text })
    else setDraft(task.title)
  }

  if (editing)
    return (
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
    )
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        className={`block min-h-11 min-w-0 cursor-text truncate px-1 text-start hover:bg-gray-1 ${
          small ? 'text-base' : 'text-[1.0625rem]'
        } ${task.done ? 'text-gray-2 line-through' : ''}`}
        title={t('tasks.clickToEdit')}
        onClick={() => {
          setDraft(task.title)
          setEditing(true)
        }}
      >
        {titleWithoutTags(task.title)}
      </button>
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          className="h-6 shrink-0 cursor-pointer border border-ink px-1.5 font-sans text-xs hover:bg-ink hover:text-paper"
          title={t('tasks.filterTag', { tag })}
          onClick={() => onTag(tag)}
          data-testid="tag-chip"
        >
          #{tag}
        </button>
      ))}
    </span>
  )
}

function SubtaskRow({ task, onTag }: { task: Task; onTag: (tag: string) => void }): React.JSX.Element {
  const { t } = useI18n()
  return (
    <li className="flex min-h-11 items-center gap-1 border-b border-gray-1 ps-10 pe-1" data-testid="subtask-row">
      <SubtaskIcon size={16} className="shrink-0 text-gray-2 rtl:-scale-x-100" />
      <Checkbox
        checked={task.done}
        onChange={() => void actions.toggle(task)}
        label={t(task.done ? 'task.markNotDone' : 'task.markDone', { title: task.title })}
      />
      <div className="min-w-0 flex-1">
        <TaskTitle task={task} onTag={onTag} small />
      </div>
      <button
        type="button"
        className="icon-btn"
        aria-label={t('tasks.deleteAria', { title: task.title })}
        title={t('common.delete')}
        onClick={() => void actions.remove(task)}
      >
        <TrashIcon size={18} />
      </button>
    </li>
  )
}

function TaskRow({
  task,
  subtasks,
  today,
  onTag,
  onOpen
}: {
  task: Task
  subtasks: Task[]
  today: string
  onTag: (tag: string) => void
  onOpen: () => void
}): React.JSX.Element {
  const i = useI18n()
  const { t, fmt } = i
  const focusTask = useData((s) => s.timer.taskId)
  const due = fmt.due(task.due_date, task.done, today)
  const subsDone = subtasks.filter((s) => s.done).length

  return (
    <>
      <li className="flex min-h-14 items-center gap-2 border-b-2 border-gray-1 pe-1" data-testid="task-row">
        <Checkbox
          checked={task.done}
          onChange={() => void actions.toggle(task)}
          label={t(task.done ? 'task.markNotDone' : 'task.markDone', { title: task.title })}
        />
        <div className="min-w-0 flex-1">
          <TaskTitle task={task} onTag={onTag} />
          {(task.rrule || subtasks.length > 0 || focusTask === task.id) && (
            <span className="flex items-center gap-3 px-1 pb-1 font-sans text-xs text-gray-3">
              {task.rrule && (
                <span className="flex items-center gap-1 truncate" data-testid="task-repeat">
                  <RepeatIcon size={13} />
                  {i.describe(task.rrule, task.due_date ?? today)}
                </span>
              )}
              {subtasks.length > 0 && (
                <span className="tnum flex items-center gap-1">
                  <SubtaskIcon size={13} className="rtl:-scale-x-100" />
                  {t('tasks.subtaskCount', { done: subsDone, total: subtasks.length })}
                </span>
              )}
              {focusTask === task.id && (
                <span className="flex items-center gap-1 font-semibold text-ink">
                  <FocusIcon size={13} />
                  {t('tasks.inFocus')}
                </span>
              )}
            </span>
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
          aria-label={t('tasks.detailsAria', { title: task.title })}
          title={t('tasks.details')}
          onClick={onOpen}
          data-testid="task-details"
        >
          <MoreIcon size={20} />
        </button>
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
      {subtasks.map((s) => (
        <SubtaskRow key={s.id} task={s} onTag={onTag} />
      ))}
    </>
  )
}

export function TasksPage(): React.JSX.Element {
  const all = useData((s) => s.tasks)
  const today = useToday()
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)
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

  const visible = useMemo(() => sortTasks(filterTasks(all, filter, query, tag)), [all, filter, query, tag])
  const children = useMemo(() => childrenByParent(all), [all])
  const tags = useMemo(() => allTags(all), [all])
  const top = all.filter((x) => x.parent_id === null)
  const left = top.filter((x) => !x.done).length
  const done = top.length - left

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

      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('tasks.tagsLabel')}>
          <span className="label-caps me-1">{t('tasks.tags')}</span>
          {tags.slice(0, 12).map((x) => (
            <button
              key={x}
              type="button"
              aria-pressed={tag === x}
              className="btn btn-sm h-8 min-h-8 px-2 font-sans text-xs"
              onClick={() => setTag(tag === x ? null : x)}
            >
              #{x}
            </button>
          ))}
          {tag && (
            <button
              type="button"
              className="icon-btn h-8 min-h-8 w-8"
              aria-label={t('tasks.clearTag')}
              title={t('tasks.clearTag')}
              onClick={() => setTag(null)}
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState
          title={
            all.length === 0
              ? t('tasks.emptyTitle')
              : query || tag
                ? t('tasks.noMatchTitle')
                : filter === 'done'
                  ? t('tasks.noneDoneTitle')
                  : t('tasks.allClearTitle')
          }
        >
          {all.length === 0
            ? t('tasks.emptyHint')
            : query || tag
              ? t('tasks.noMatchHint', { query: query || `#${tag}` })
              : filter === 'done'
                ? t('tasks.noneDoneHint')
                : t('tasks.allClearHint')}
        </EmptyState>
      ) : (
        <ul className="border-t-2 border-ink" aria-label={t('tasks.listLabel')}>
          {visible.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              subtasks={children.get(task.id) ?? []}
              today={today}
              onTag={(x) => setTag(tag === x ? null : x)}
              onOpen={() => setOpen(task.id)}
            />
          ))}
        </ul>
      )}
      {open !== null && <TaskDialog taskId={open} onClose={() => setOpen(null)} />}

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
