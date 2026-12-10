import { useMemo, useState } from 'react'
import { addDays, parseISODate } from '@shared/date'
import { bestStreak, checksByHabit, habitStreak, weekEnding } from '@shared/habits'
import { WEEKDAY_CODES } from '@shared/recurrence'
import type { Habit } from '@shared/types'
import { AppFrame } from '../components/AppFrame'
import { Checkbox, EmptyState } from '../components/Controls'
import { ChevronLeft, ChevronRight, TrashIcon } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { habits as actions, useData } from '../store/data'

function AddHabit(): React.JSX.Element {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = title.trim()
    if (text && (await actions.create(text))) setTitle('')
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex gap-2" aria-label={t('habits.add')}>
      <input
        className="field flex-1 text-lg"
        placeholder={t('habits.placeholder')}
        aria-label={t('habits.titleLabel')}
        maxLength={500}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <button type="submit" className="btn btn-primary px-6" disabled={!title.trim()}>
        {t('common.add')}
      </button>
    </form>
  )
}

function HabitTitle({ habit }: { habit: Habit }): React.JSX.Element {
  const { t } = useI18n()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(habit.title)
  const save = (): void => {
    const text = draft.trim()
    setEditing(false)
    if (text && text !== habit.title) void actions.rename(habit.id, text)
    else setDraft(habit.title)
  }
  if (editing)
    return (
      <input
        autoFocus
        className="field h-11 w-full"
        aria-label={t('habits.renameLabel')}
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
            setDraft(habit.title)
            setEditing(false)
          }
        }}
      />
    )
  return (
    <button
      type="button"
      className="block min-h-11 w-full cursor-text truncate px-1 text-start hover:bg-gray-1"
      title={t('tasks.clickToEdit')}
      onClick={() => {
        setDraft(habit.title)
        setEditing(true)
      }}
    >
      {habit.title}
    </button>
  )
}

export function HabitsPage(): React.JSX.Element {
  const i = useI18n()
  const { t, tn, fmt } = i
  const today = useToday()
  const list = useData((s) => s.habits)
  const checks = useData((s) => s.habitChecks)
  // The grid shows seven days ending on `last` (today by default).
  const [last, setLast] = useState(today)
  const days = weekEnding(last)
  const byHabit = useMemo(() => checksByHabit(checks), [checks])
  const doneToday = list.filter((h) => byHabit.get(h.id)?.has(today)).length

  return (
    <AppFrame testId="habits-page">
      <AddHabit />
      {list.length === 0 ? (
        <EmptyState title={t('habits.emptyTitle')}>{t('habits.emptyHint')}</EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="me-auto font-sans text-sm text-gray-3" data-testid="habits-today">
              {t('habits.todayCount', { done: doneToday, total: list.length })}
            </p>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('habits.prevWeek')}
              title={t('habits.prevWeek')}
              onClick={() => setLast(addDays(last, -7))}
            >
              <ChevronLeft size={20} className="rtl:-scale-x-100" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('habits.nextWeek')}
              title={t('habits.nextWeek')}
              disabled={last >= today}
              onClick={() => setLast(addDays(last, 7) > today ? today : addDays(last, 7))}
            >
              <ChevronRight size={20} className="rtl:-scale-x-100" />
            </button>
            {last !== today && (
              <button type="button" className="btn btn-sm" onClick={() => setLast(today)}>
                {t('habits.thisWeek')}
              </button>
            )}
          </div>
          <table className="w-full border-collapse" aria-label={t('habits.gridLabel')}>
            <thead>
              <tr className="border-b-2 border-ink">
                <th scope="col" className="label-caps py-2 text-start">
                  {t('habits.habit')}
                </th>
                {days.map((d) => {
                  const date = parseISODate(d)
                  return (
                    <th
                      key={d}
                      scope="col"
                      className={`w-12 py-1 text-center font-sans text-xs ${d === today ? 'bg-ink text-paper' : 'text-gray-3'}`}
                    >
                      <span className="block">{fmt.weekdayName(WEEKDAY_CODES[date.getDay()]!, 'short')}</span>
                      <span className="tnum block text-sm font-semibold">{date.getDate()}</span>
                    </th>
                  )
                })}
                <th scope="col" className="label-caps w-28 py-2 text-end">
                  {t('habits.streak')}
                </th>
                <th scope="col" className="w-11">
                  <span className="sr-only">{t('common.delete')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((h) => {
                const dates = byHabit.get(h.id)
                const streak = habitStreak(dates, today)
                return (
                  <tr key={h.id} className="border-b border-gray-1" data-testid="habit-row">
                    <th scope="row" className="max-w-0 py-1 text-start font-normal">
                      <HabitTitle habit={h} />
                    </th>
                    {days.map((d) => {
                      const on = dates?.has(d) ?? false
                      return (
                        <td key={d} className="text-center">
                          <span className="inline-flex justify-center">
                            <Checkbox
                              checked={on}
                              onChange={() => void actions.set(h.id, d, !on)}
                              label={t('habits.markAria', { title: h.title, date: fmt.shortDate(d, today) })}
                            />
                          </span>
                        </td>
                      )
                    })}
                    <td className="py-1 text-end font-sans text-sm">
                      <span className="block font-semibold">{tn('progress.days', streak)}</span>
                      <span className="block text-xs text-gray-3">{t('habits.best', { days: bestStreak(dates) })}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`${t('common.delete')}: ${h.title}`}
                        title={t('common.delete')}
                        onClick={() => void actions.remove(h)}
                      >
                        <TrashIcon size={18} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="font-sans text-xs text-gray-3">{t('habits.hint')}</p>
        </>
      )}
    </AppFrame>
  )
}
