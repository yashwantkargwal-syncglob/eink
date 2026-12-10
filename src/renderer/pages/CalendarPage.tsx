import { useMemo, useState } from 'react'
import { addDays, monthGrid, parseISODate } from '@shared/date'
import { occurrenceEnd, periodRange } from '@shared/progress'
import { expandEvents, WEEKDAY_CODES } from '@shared/recurrence'
import { sortTasks, titleWithoutTags } from '@shared/tasks'
import type { Occurrence, Task } from '@shared/types'
import { Checkbox, EmptyState, PriorityBars, SectionTitle, Segmented } from '../components/Controls'
import { EventDialog, ScopeDialog, type EventDialogTarget } from '../components/EventDialog'
import { ChevronLeft, ChevronRight, JournalIcon, PinIcon, RepeatIcon, TrashIcon, UploadIcon } from '../components/Icons'
import { useNow, useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import {
  checkinOf,
  checkins as checkinActions,
  events as eventActions,
  tasks as taskActions,
  useData
} from '../store/data'
import { openJournal, refresh } from '../store/ui'

function AddEventForm({ date, onMore }: { date: string; onMore: () => void }): React.JSX.Element {
  const [time, setTime] = useState('')
  const [title, setTitle] = useState('')
  const { t } = useI18n()
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    const created = await eventActions.create({ date, time: time || null, title: text })
    if (created) {
      setTitle('')
      setTime('')
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2" aria-label={t('calendar.newEvent')}>
      <div className="flex gap-2">
        <input
          type="time"
          className="field w-32 font-sans text-sm"
          aria-label={t('calendar.quickTime')}
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />
        <input
          className="field min-w-0 flex-1"
          placeholder={t('calendar.quickTitle')}
          aria-label={t('calendar.quickTitle')}
          maxLength={500}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary min-w-fit flex-1" disabled={!title.trim()}>
          {t('calendar.addEvent')}
        </button>
        <button type="button" className="btn min-w-fit flex-1" onClick={onMore}>
          {t('calendar.moreOptions')}
        </button>
      </div>
      <p className="font-sans text-xs text-gray-3">{t('calendar.allDayHint')}</p>
    </form>
  )
}

function DayPanel({
  date,
  today,
  occurrences,
  onOpen,
  onNew
}: {
  date: string
  today: string
  occurrences: Occurrence[]
  onOpen: (o: Occurrence) => void
  onNew: () => void
}): React.JSX.Element {
  const allTasks = useData((s) => s.tasks)
  const hour12 = useData((s) => s.settings.hour12)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const subs = useData((s) => s.subscriptions)
  const subNames = useMemo(() => new Map(subs.map((x) => [x.id, x.name])), [subs])
  const answers = useData((s) => s.checkins)
  const now = useNow('minute')
  const { t, fmt, describe } = useI18n()
  const [deleting, setDeleting] = useState<Occurrence | null>(null)
  const dayEvents = useMemo(() => occurrences.filter((o) => o.date === date), [occurrences, date])
  const dayTasks = useMemo(() => sortTasks(allTasks.filter((x) => x.due_date === date)), [allTasks, date])

  return (
    <aside className="flex flex-col gap-6 border-s-2 border-ink ps-8" aria-label={t('calendar.selectedDay')}>
      <div className="flex items-start gap-2">
        <div className="me-auto">
          <p className="label-caps">{fmt.relativeDistance(date, today)}</p>
          <h2 className="mt-1 text-2xl leading-tight font-semibold">{fmt.longDate(date)}</h2>
        </div>
        {date <= today && (
          <button
            type="button"
            className="btn btn-sm shrink-0"
            onClick={() => openJournal(date, pageTurn)}
            title={t('calendar.openJournal')}
            data-testid="open-journal"
          >
            <JournalIcon size={16} />
            {t('page.journal')}
          </button>
        )}
      </div>

      <section>
        <SectionTitle>{t('calendar.events')}</SectionTitle>
        {dayEvents.length === 0 ? (
          <p className="py-1 text-gray-3">{t('calendar.noEvents')}</p>
        ) : (
          <ul>
            {dayEvents.map((o) => {
              const e = o.event
              const time = e.time
                ? `${fmt.time(e.time, hour12)}${e.end_time ? `–${fmt.time(e.end_time, hour12)}` : ''}`
                : t('common.allDay')
              const linked = e.subscription_id !== null ? (subNames.get(e.subscription_id) ?? '') : null
              // Once an occurrence is over it can be ticked off ("Was it completed?"), linked ones too.
              const ended = occurrenceEnd(e, o.date).getTime() <= now.getTime()
              const answer = checkinOf(answers, e.id, o.date)?.status
              const check = ended ? (
                <Checkbox
                  checked={answer === 'done'}
                  onChange={() => void checkinActions.set(e, o.date, answer === 'done' ? null : 'done')}
                  label={t('event.markDone', { title: e.title, date: fmt.shortDate(o.date, today) })}
                />
              ) : null
              const details = (
                <>
                  <span className="tnum w-24 shrink-0 font-sans text-sm text-gray-3">{time}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate ${answer === 'done' ? 'text-gray-3 line-through' : ''}`}>{e.title}</span>
                    {answer === 'missed' && (
                      <span className="font-sans text-xs text-gray-3" data-testid="checkin-missed">
                        {t('event.statusMissed')}
                      </span>
                    )}
                    {(o.recurring || e.location || linked !== null) && (
                      <span className="flex items-center gap-2 truncate font-sans text-xs text-gray-3">
                        {o.recurring && (
                          <span className="flex items-center gap-1 truncate">
                            <RepeatIcon size={13} />
                            {describe(e.rrule, e.date)}
                          </span>
                        )}
                        {e.location && (
                          <span className="flex items-center gap-1 truncate">
                            <PinIcon size={13} />
                            {e.location}
                          </span>
                        )}
                        {linked !== null && (
                          <span className="truncate" data-testid="linked-label">
                            {t('sub.readOnly', { name: linked })}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                </>
              )
              // Events from a linked calendar (Google) are read-only: no editor and no delete button.
              if (linked !== null) {
                return (
                  <li
                    key={`${e.id}:${o.date}`}
                    className="flex min-h-11 items-center gap-3 border-b border-gray-1 py-1"
                    data-testid="event-row"
                  >
                    {check}
                    {details}
                  </li>
                )
              }
              return (
                <li key={`${e.id}:${o.date}`} className="flex min-h-11 items-center gap-2 border-b border-gray-1">
                  {check}
                  <button
                    type="button"
                    className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1 text-start hover:bg-gray-1"
                    aria-label={t('calendar.openEvent', { title: e.title })}
                    onClick={() => onOpen(o)}
                    data-testid="event-row"
                  >
                    {details}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`${t('event.delete')}: ${e.title}`}
                    title={t('event.delete')}
                    onClick={() => {
                      if (o.recurring) setDeleting(o)
                      else void eventActions.removeOccurrence(e, o.date, 'all')
                    }}
                  >
                    <TrashIcon size={18} />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle>{t('calendar.tasksDue')}</SectionTitle>
        {dayTasks.length === 0 ? (
          <p className="py-1 text-gray-3">{t('calendar.noTasks')}</p>
        ) : (
          <ul>
            {dayTasks.map((task) => (
              <li key={task.id} className="flex items-center gap-1 border-b border-gray-1">
                <Checkbox
                  checked={task.done}
                  onChange={() => void taskActions.toggle(task)}
                  label={t(task.done ? 'task.markNotDone' : 'task.markDone', { title: task.title })}
                />
                <span className={`min-w-0 flex-1 truncate ${task.done ? 'text-gray-2 line-through' : ''}`}>
                  {task.title}
                </span>
                <PriorityBars priority={task.priority} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle>{t('calendar.newEvent')}</SectionTitle>
        <AddEventForm key={date} date={date} onMore={onNew} />
      </section>

      {deleting && (
        <ScopeDialog
          kind="delete"
          scopes={['this', 'following', 'all']}
          onClose={() => setDeleting(null)}
          onChoose={(scope) => {
            const o = deleting
            setDeleting(null)
            void eventActions.removeOccurrence(o.event, o.date, scope)
          }}
        />
      )}
    </aside>
  )
}

type CalendarView = 'month' | 'week'

/** Seven columns with each day's events and the tasks due that day. */
function WeekGrid({
  days,
  today,
  selected,
  occurrences,
  tasks,
  onSelect,
  onOpen
}: {
  days: string[]
  today: string
  selected: string
  occurrences: Occurrence[]
  tasks: Task[]
  onSelect: (d: string) => void
  onOpen: (o: Occurrence) => void
}): React.JSX.Element {
  const { t, fmt } = useI18n()
  const hour12 = useData((s) => s.settings.hour12)
  return (
    <div className="grid grid-cols-7 border-s border-t border-gray-1" data-testid="week-grid">
      {days.map((d) => {
        const date = parseISODate(d)
        const isToday = d === today
        const isSelected = d === selected
        const dayEvents = occurrences.filter((o) => o.date === d)
        const dayTasks = tasks.filter((x) => x.due_date === d && !x.done)
        return (
          <div key={d} className="flex min-h-[22rem] min-w-0 flex-col border-e border-b border-gray-1">
            <button
              type="button"
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              aria-label={fmt.longDate(d)}
              onClick={() => onSelect(d)}
              className={`flex cursor-pointer flex-col items-center border-b-2 border-ink py-1.5 ${
                isToday ? 'bg-ink text-paper' : 'hover:bg-gray-1'
              }`}
              style={
                isSelected
                  ? { outline: `2px solid var(${isToday ? '--pb-paper' : '--pb-ink'})`, outlineOffset: '-5px' }
                  : undefined
              }
            >
              <span className="label-caps text-current">{fmt.weekdayName(WEEKDAY_CODES[date.getDay()]!, 'short')}</span>
              <span className="tnum text-xl leading-tight font-semibold">{date.getDate()}</span>
            </button>
            <ul className="flex flex-col gap-1 p-1">
              {dayEvents.map((o) => {
                const linked = o.event.subscription_id !== null
                const content = (
                  <>
                    <span className="tnum block font-sans text-[0.6875rem] text-gray-3">
                      {o.event.time ? fmt.time(o.event.time, hour12) : t('common.allDay')}
                    </span>
                    <span className="line-clamp-3 text-sm leading-snug wrap-anywhere">{o.event.title}</span>
                  </>
                )
                return (
                  <li key={`${o.event.id}:${o.date}`}>
                    {linked ? (
                      <div className="border-s-2 border-ink px-1.5 py-0.5">{content}</div>
                    ) : (
                      <button
                        type="button"
                        className="block w-full cursor-pointer border-s-2 border-ink px-1.5 py-0.5 text-start hover:bg-gray-1"
                        onClick={() => onOpen(o)}
                        aria-label={t('calendar.openEvent', { title: o.event.title })}
                      >
                        {content}
                      </button>
                    )}
                  </li>
                )
              })}
              {dayTasks.map((x) => (
                <li key={`t${x.id}`} className="flex items-start gap-1 px-1 text-sm leading-snug text-gray-3">
                  <span className="mt-1 inline-block h-2.5 w-2.5 shrink-0 border border-current" aria-hidden="true" />
                  <span className="line-clamp-3 min-w-0 wrap-anywhere">
                    <span className="sr-only">{t('calendar.tasksDue')}: </span>
                    {titleWithoutTags(x.title)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

export function CalendarPage(): React.JSX.Element {
  const today = useToday()
  const weekStart = useData((s) => s.settings.weekStart)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const allEvents = useData((s) => s.events)
  const allTasks = useData((s) => s.tasks)
  const { t, tn, fmt } = useI18n()
  const [selected, setSelected] = useState(today)
  const [mode, setMode] = useState<CalendarView>('month')
  const [dialog, setDialog] = useState<EventDialogTarget | null>(null)
  const [view, setView] = useState(() => {
    const d = parseISODate(today)
    return { year: d.getFullYear(), month: d.getMonth() }
  })

  const week = periodRange('week', selected, weekStart)
  const days = useMemo(
    () =>
      mode === 'week'
        ? Array.from({ length: 7 }, (_, k) => addDays(week.from, k))
        : monthGrid(view.year, view.month, weekStart),
    [mode, week.from, view, weekStart]
  )

  // Every occurrence (repeating events expanded) visible in the grid, plus the selected day.
  const from = days[0] < selected ? days[0] : selected
  const to = days[days.length - 1] > selected ? days[days.length - 1] : selected
  const occurrences = useMemo(() => expandEvents(allEvents, from, to), [allEvents, from, to])

  // Dots: events + open tasks per day, capped at 3.
  const dots = useMemo(() => {
    const m = new Map<string, number>()
    for (const o of occurrences) m.set(o.date, (m.get(o.date) ?? 0) + 1)
    for (const x of allTasks) if (!x.done && x.due_date) m.set(x.due_date, (m.get(x.due_date) ?? 0) + 1)
    return m
  }, [occurrences, allTasks])

  // Month changes are small in-page actions: at most a partial refresh.
  const partial = (): void => refresh(pageTurn === 'instant' ? 'instant' : 'partial')

  const shiftMonth = (delta: number): void => {
    if (mode === 'week') {
      const next = addDays(selected, 7 * delta)
      const d = parseISODate(next)
      setSelected(next)
      setView({ year: d.getFullYear(), month: d.getMonth() })
    } else {
      const d = new Date(view.year, view.month + delta, 1)
      setView({ year: d.getFullYear(), month: d.getMonth() })
    }
    partial()
  }

  const changeMode = (m: CalendarView): void => {
    setMode(m)
    if (m === 'month') {
      const d = parseISODate(selected)
      setView({ year: d.getFullYear(), month: d.getMonth() })
    }
    partial()
  }

  const goToday = (): void => {
    const d = parseISODate(today)
    setView({ year: d.getFullYear(), month: d.getMonth() })
    setSelected(today)
    partial()
  }

  const prefix = `${view.year}-${String(view.month + 1).padStart(2, '0')}`
  const monthTitle = fmt.monthName(view.month)
  const weekTitle = `${fmt.dayMonth(week.from)} – ${fmt.dayMonth(week.to)}`

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)] gap-8 px-10 py-8">
      <section aria-label={t('calendar.monthLabel')}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="me-auto text-3xl font-semibold" aria-live="polite" data-testid="calendar-title">
            {mode === 'week' ? (
              <span className="text-2xl">{weekTitle}</span>
            ) : (
              <>
                {monthTitle} <span className="tnum font-normal text-gray-3">{view.year}</span>
              </>
            )}
          </h2>
          <Segmented
            label={t('calendar.viewLabel')}
            value={mode}
            size="sm"
            options={[
              { value: 'month', label: t('calendar.month') },
              { value: 'week', label: t('calendar.week') }
            ]}
            onChange={changeMode}
          />
          <button
            type="button"
            className="btn btn-sm w-11 px-0"
            aria-label={t('calendar.importIcs')}
            title={t('calendar.importIcs')}
            onClick={() => void eventActions.importIcs()}
          >
            <UploadIcon size={18} />
          </button>
          <button type="button" className="btn btn-sm" onClick={goToday}>
            {t('calendar.backToToday')}
          </button>
          <button
            type="button"
            className="btn btn-sm w-11 px-0"
            aria-label={t(mode === 'week' ? 'calendar.prevWeek' : 'calendar.prevMonth')}
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={20} className="rtl:-scale-x-100" />
          </button>
          <button
            type="button"
            className="btn btn-sm w-11 px-0"
            aria-label={t(mode === 'week' ? 'calendar.nextWeek' : 'calendar.nextMonth')}
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={20} className="rtl:-scale-x-100" />
          </button>
        </div>

        {mode === 'week' ? (
          <WeekGrid
            days={days}
            today={today}
            selected={selected}
            occurrences={occurrences}
            tasks={allTasks}
            onSelect={setSelected}
            onOpen={(o) => setDialog({ kind: 'edit', occurrence: o })}
          />
        ) : (
          <>
            <div className="grid grid-cols-7 border-b-2 border-ink" aria-hidden="true">
              {fmt.weekdayHeaders(weekStart).map((w) => (
                <div key={w} className="label-caps py-2 text-center">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7" role="grid" aria-label={`${monthTitle} ${view.year}`}>
              {days.map((d) => {
                const inMonth = d.startsWith(prefix)
                const isToday = d === today
                const isSelected = d === selected
                const total = dots.get(d) ?? 0
                const count = Math.min(3, total)
                const dayNum = Number(d.slice(8))
                return (
                  <button
                    key={d}
                    type="button"
                    role="gridcell"
                    aria-selected={isSelected}
                    aria-current={isToday ? 'date' : undefined}
                    aria-label={`${fmt.longDate(d)}${total ? `, ${tn('calendar.items', total)}` : ''}`}
                    onClick={() => setSelected(d)}
                    onDoubleClick={() => setDialog({ kind: 'new', date: d })}
                    className={`relative flex h-[4.5rem] cursor-pointer flex-col items-start justify-between border-e border-b border-gray-1 p-2 text-start [&:nth-child(7n+1)]:border-s ${
                      isToday
                        ? 'bg-ink text-paper'
                        : inMonth
                          ? 'bg-paper hover:bg-gray-1'
                          : 'bg-paper text-gray-2 hover:bg-gray-1'
                    }`}
                    style={
                      isSelected
                        ? {
                            outline: '2px solid var(--pb-ink)',
                            outlineOffset: isToday ? '-6px' : '-4px',
                            ...(isToday ? { outlineColor: 'var(--pb-paper)' } : {})
                          }
                        : undefined
                    }
                  >
                    <span className={`tnum text-lg leading-none ${isToday || isSelected ? 'font-bold' : ''}`}>
                      {dayNum}
                    </span>
                    <span className="flex h-2 gap-1" aria-hidden="true">
                      {Array.from({ length: count }, (_, i) => (
                        <span key={i} className={`h-1.5 w-1.5 ${isToday ? 'bg-paper' : 'bg-ink'}`} />
                      ))}
                    </span>
                  </button>
                )
              })}
            </div>
          </>
        )}
        {allEvents.length === 0 && allTasks.length === 0 && (
          <div className="mt-6">
            <EmptyState title={t('calendar.emptyTitle')}>{t('calendar.emptyHint')}</EmptyState>
          </div>
        )}
      </section>

      <DayPanel
        date={selected}
        today={today}
        occurrences={occurrences}
        onOpen={(o) => setDialog({ kind: 'edit', occurrence: o })}
        onNew={() => setDialog({ kind: 'new', date: selected })}
      />

      {dialog && <EventDialog target={dialog} onClose={() => setDialog(null)} />}
    </div>
  )
}
