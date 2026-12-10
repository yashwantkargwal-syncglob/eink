import { useId, useState } from 'react'
import { toISODate } from '@shared/date'
import { childrenByParent } from '@shared/tasks'
import type { Priority } from '@shared/types'
import { useI18n } from '../i18n'
import { taskRepeatOptions } from '../lib/taskRepeat'
import { tasks as actions, timer, useData } from '../store/data'
import { navigate } from '../store/ui'
import { Checkbox, Segmented } from './Controls'
import { Field, Modal } from './Dialog'
import { FocusIcon, TrashIcon } from './Icons'

/** Details of a task: due date, repeat, priority and subtasks. Every change is saved at once. */
export function TaskDialog({ taskId, onClose }: { taskId: number; onClose: () => void }): React.JSX.Element | null {
  const i = useI18n()
  const { t } = i
  const all = useData((s) => s.tasks)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const focusTask = useData((s) => s.timer.taskId)
  const task = all.find((x) => x.id === taskId)
  const subs = task ? (childrenByParent(all).get(task.id) ?? []) : []
  const [sub, setSub] = useState('')
  const ids = { due: useId(), repeat: useId(), sub: useId() }
  if (!task) return null

  const today = toISODate(new Date())
  const base = task.due_date ?? today
  const priorities = [
    { value: 1, label: t('priority.low') },
    { value: 2, label: t('priority.medium') },
    { value: 3, label: t('priority.high') }
  ] as const satisfies readonly { value: Priority; label: string }[]

  const addSub = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = sub.trim()
    if (!text) return
    if (await actions.create({ title: text, parent_id: task.id })) setSub('')
  }

  return (
    <Modal
      title={task.title}
      onClose={onClose}
      width="34rem"
      testId="task-dialog"
      footerStart={
        <button
          type="button"
          className="btn"
          onClick={() => {
            onClose()
            void actions.remove(task)
          }}
        >
          <TrashIcon size={18} />
          {t('common.delete')}
        </button>
      }
      footer={
        <>
          {task.parent_id === null && !task.done && (
            <button
              type="button"
              className="btn"
              aria-pressed={focusTask === task.id}
              onClick={() => {
                onClose()
                void timer.setTask(task.id)
                navigate('focus', pageTurn)
              }}
            >
              <FocusIcon size={18} />
              {t('tasks.focusOn')}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('common.done')}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('tasks.dueLabel')} htmlFor={ids.due}>
            <input
              id={ids.due}
              type="date"
              className="field w-44 font-sans text-sm"
              value={task.due_date ?? ''}
              onChange={(e) => void actions.update(task.id, { due_date: e.target.value || null })}
            />
          </Field>
          {task.due_date && !task.rrule && (
            <button
              type="button"
              className="btn btn-sm mb-1"
              onClick={() => void actions.update(task.id, { due_date: null })}
            >
              {t('tasks.noDate')}
            </button>
          )}
        </div>

        {task.parent_id === null && (
          <Field label={t('event.repeat')} htmlFor={ids.repeat}>
            <select
              id={ids.repeat}
              className="field font-sans text-sm"
              value={task.rrule ?? ''}
              onChange={(e) => {
                const rrule = e.target.value || null
                // A repeating task needs a date to repeat from: today when it has none.
                void actions.update(task.id, rrule && !task.due_date ? { rrule, due_date: today } : { rrule })
              }}
            >
              <option value="">{t('repeat.none')}</option>
              {taskRepeatOptions(i.describe, base, task.rrule).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className="mt-1 font-sans text-xs text-gray-3">{t('tasks.repeatHint')}</p>
          </Field>
        )}

        <div className="flex flex-col gap-1">
          <span className="label-caps">{t('tasks.priority')}</span>
          <Segmented
            label={t('tasks.priority')}
            value={task.priority}
            options={priorities}
            size="sm"
            onChange={(p) => void actions.update(task.id, { priority: p })}
          />
        </div>

        {task.parent_id === null && (
          <div className="flex flex-col gap-1">
            <label className="label-caps" htmlFor={ids.sub}>
              {t('tasks.subtasks')}
            </label>
            {subs.length > 0 && (
              <ul className="border-t border-gray-1">
                {subs.map((s) => (
                  <li key={s.id} className="flex items-center gap-1 border-b border-gray-1">
                    <Checkbox
                      checked={s.done}
                      onChange={() => void actions.toggle(s)}
                      label={t(s.done ? 'task.markNotDone' : 'task.markDone', { title: s.title })}
                    />
                    <span className={`min-w-0 flex-1 truncate ${s.done ? 'text-gray-2 line-through' : ''}`}>
                      {s.title}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t('tasks.deleteAria', { title: s.title })}
                      title={t('common.delete')}
                      onClick={() => void actions.remove(s)}
                    >
                      <TrashIcon size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form className="flex gap-2" onSubmit={(e) => void addSub(e)}>
              <input
                id={ids.sub}
                className="field min-w-0 flex-1"
                placeholder={t('tasks.subtaskPlaceholder')}
                maxLength={500}
                value={sub}
                onChange={(e) => setSub(e.target.value)}
              />
              <button type="submit" className="btn" disabled={!sub.trim()}>
                {t('common.add')}
              </button>
            </form>
          </div>
        )}
      </div>
    </Modal>
  )
}
