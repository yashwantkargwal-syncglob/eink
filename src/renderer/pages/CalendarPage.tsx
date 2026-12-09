import { useMemo, useState } from 'react'
import {
  formatLongDate,
  formatTime,
  monthGrid,
  MONTHS,
  parseISODate,
  relativeDistance,
  weekdayHeaders
} from '@shared/date'
import { sortTasks } from '@shared/tasks'
import { Checkbox, EmptyState, PriorityBars, SectionTitle } from '../components/Controls'
import { ChevronLeft, ChevronRight, TrashIcon } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { events as eventActions, tasks as taskActions, useData } from '../store/data'
import { refresh } from '../store/ui'

function AddEventForm({ date }: { date: string }): React.JSX.Element {
  const [time, setTime] = useState('')
  const [title, setTitle] = useState('')
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    const created = await eventActions.create({ date, time: time || null, title: t })
    if (created) {
      setTitle('')
      setTime('')
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2" aria-label="Add an event">
      <div className="flex gap-2">
        <input
          type="time"
          className="field w-32 font-sans text-sm"
          aria-label="Time (optional, empty means all day)"
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />
        <input
          className="field min-w-0 flex-1"
          placeholder="Event title"
          aria-label="Event title"
          maxLength={500}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <button type="submit" className="btn btn-primary" disabled={!title.trim()}>
        Add event
      </button>
      <p className="font-sans text-xs text-gray-3">Leave the time empty for an all-day event.</p>
    </form>
  )
}

function DayPanel({ date, today }: { date: string; today: string }): React.JSX.Element {
  const allEvents = useData((s) => s.events)
  const allTasks = useData((s) => s.tasks)
  const hour12 = useData((s) => s.settings.hour12)
  const dayEvents = useMemo(
    () =>
      allEvents
        .filter((e) => e.date === date)
        .sort((a, b) => {
          if (a.time === b.time) return a.id - b.id
          if (a.time === null) return -1
          if (b.time === null) return 1
          return a.time < b.time ? -1 : 1
        }),
    [allEvents, date]
  )
  const dayTasks = useMemo(() => sortTasks(allTasks.filter((t) => t.due_date === date)), [allTasks, date])

  return (
    <aside className="flex flex-col gap-6 border-l-2 border-ink pl-8" aria-label="Selected day">
      <div>
        <p className="label-caps">{relativeDistance(date, today)}</p>
        <h2 className="mt-1 text-2xl leading-tight font-semibold">{formatLongDate(date)}</h2>
      </div>

      <section>
        <SectionTitle>Events</SectionTitle>
        {dayEvents.length === 0 ? (
          <p className="py-1 text-gray-3">No events.</p>
        ) : (
          <ul>
            {dayEvents.map((e) => (
              <li key={e.id} className="flex min-h-11 items-center gap-3 border-b border-gray-1">
                <span className="tnum w-20 shrink-0 font-sans text-sm text-gray-3">
                  {e.time ? formatTime(e.time, hour12) : 'All day'}
                </span>
                <span className="min-w-0 flex-1 truncate">{e.title}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Delete event “${e.title}”`}
                  onClick={() => void eventActions.remove(e)}
                >
                  <TrashIcon size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle>Tasks due</SectionTitle>
        {dayTasks.length === 0 ? (
          <p className="py-1 text-gray-3">No tasks due.</p>
        ) : (
          <ul>
            {dayTasks.map((t) => (
              <li key={t.id} className="flex items-center gap-1 border-b border-gray-1">
                <Checkbox
                  checked={t.done}
                  onChange={() => void taskActions.toggle(t)}
                  label={`Mark “${t.title}” ${t.done ? 'not done' : 'done'}`}
                />
                <span className={`min-w-0 flex-1 truncate ${t.done ? 'text-gray-2 line-through' : ''}`}>{t.title}</span>
                <PriorityBars priority={t.priority} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle>New event</SectionTitle>
        <AddEventForm key={date} date={date} />
      </section>
    </aside>
  )
}

export function CalendarPage(): React.JSX.Element {
  const today = useToday()
  const weekStart = useData((s) => s.settings.weekStart)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const allEvents = useData((s) => s.events)
  const allTasks = useData((s) => s.tasks)
  const [selected, setSelected] = useState(today)
  const [view, setView] = useState(() => {
    const d = parseISODate(today)
    return { year: d.getFullYear(), month: d.getMonth() }
  })

  const days = useMemo(() => monthGrid(view.year, view.month, weekStart), [view, weekStart])

  // Dots: events + open tasks per day, capped at 3.
  const dots = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of allEvents) m.set(e.date, (m.get(e.date) ?? 0) + 1)
    for (const t of allTasks) if (!t.done && t.due_date) m.set(t.due_date, (m.get(t.due_date) ?? 0) + 1)
    return m
  }, [allEvents, allTasks])

  // Month changes are small in-page actions: at most a partial refresh.
  const partial = (): void => refresh(pageTurn === 'instant' ? 'instant' : 'partial')

  const shiftMonth = (delta: number): void => {
    const d = new Date(view.year, view.month + delta, 1)
    setView({ year: d.getFullYear(), month: d.getMonth() })
    partial()
  }

  const goToday = (): void => {
    const d = parseISODate(today)
    setView({ year: d.getFullYear(), month: d.getMonth() })
    setSelected(today)
    partial()
  }

  const prefix = `${view.year}-${String(view.month + 1).padStart(2, '0')}`

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)] gap-8 px-10 py-8">
      <section aria-label="Month">
        <div className="mb-4 flex items-center gap-2">
          <h2 className="mr-auto text-3xl font-semibold" aria-live="polite">
            {MONTHS[view.month]} <span className="tnum font-normal text-gray-3">{view.year}</span>
          </h2>
          <button type="button" className="btn btn-sm" onClick={goToday}>
            Back to today
          </button>
          <button
            type="button"
            className="btn btn-sm w-11 px-0"
            aria-label="Previous month"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <button type="button" className="btn btn-sm w-11 px-0" aria-label="Next month" onClick={() => shiftMonth(1)}>
            <ChevronRight size={20} />
          </button>
        </div>

        <div className="grid grid-cols-7 border-b-2 border-ink" aria-hidden="true">
          {weekdayHeaders(weekStart).map((w) => (
            <div key={w} className="label-caps py-2 text-center">
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7" role="grid" aria-label={`${MONTHS[view.month]} ${view.year}`}>
          {days.map((d) => {
            const inMonth = d.startsWith(prefix)
            const isToday = d === today
            const isSelected = d === selected
            const count = Math.min(3, dots.get(d) ?? 0)
            const dayNum = Number(d.slice(8))
            return (
              <button
                key={d}
                type="button"
                role="gridcell"
                aria-selected={isSelected}
                aria-current={isToday ? 'date' : undefined}
                aria-label={`${formatLongDate(d)}${count ? `, ${dots.get(d)} items` : ''}`}
                onClick={() => setSelected(d)}
                className={`relative flex h-[4.5rem] cursor-pointer flex-col items-start justify-between border-r border-b border-gray-1 p-2 text-left [&:nth-child(7n+1)]:border-l ${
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
        {allEvents.length === 0 && allTasks.length === 0 && (
          <div className="mt-6">
            <EmptyState title="Your calendar is empty">Pick a day and add an event in the side panel.</EmptyState>
          </div>
        )}
      </section>

      <DayPanel date={selected} today={today} />
    </div>
  )
}
