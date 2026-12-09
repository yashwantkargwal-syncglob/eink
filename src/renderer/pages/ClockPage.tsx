import { useMemo } from 'react'
import { dueInfo, formatLongDate, formatTime, toISODate, WEEKDAYS } from '@shared/date'
import { upNext } from '@shared/tasks'
import { AnalogClock } from '../components/AnalogClock'
import { Checkbox, EmptyState, PriorityBars, SectionTitle } from '../components/Controls'
import { useNow, useToday } from '../hooks/useNow'
import { quoteOfTheDay } from '../lib/quotes'
import { tasks as taskActions, useData } from '../store/data'
import { navigate } from '../store/ui'

/** The only part of the page that ticks. */
function ClockHero(): React.JSX.Element {
  const face = useData((s) => s.settings.clockFace)
  const seconds = useData((s) => s.settings.secondHand)
  const hour12 = useData((s) => s.settings.hour12)
  const now = useNow(seconds ? 'second' : 'minute')
  const time = formatTime(now, hour12)
  const [main, suffix] = hour12 ? time.split(' ') : [time, '']
  return (
    <section aria-label="Clock" className="flex flex-col items-center gap-6">
      <AnalogClock time={now} face={face} seconds={seconds} size="clamp(220px, calc(100vh - 470px), 300px)" />
      <div className="text-center">
        <p className="tnum text-[4.25rem] leading-none font-semibold tracking-tight" aria-live="off">
          {main}
          {suffix && <span className="ml-2 align-top text-2xl font-semibold">{suffix}</span>}
        </p>
        <p className="mt-3 text-xl">{WEEKDAYS[now.getDay()]}</p>
        <p className="text-gray-3">{formatLongDate(toISODate(now)).split(', ')[1]}</p>
      </div>
    </section>
  )
}

function UpNext({ today }: { today: string }): React.JSX.Element {
  const allTasks = useData((s) => s.tasks)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const list = useMemo(() => upNext(allTasks, today, 3), [allTasks, today])
  return (
    <section aria-label="Up next">
      <SectionTitle
        aside={
          <button
            type="button"
            className="cursor-pointer underline underline-offset-2 hover:no-underline"
            onClick={() => navigate('tasks', pageTurn)}
          >
            All tasks
          </button>
        }
      >
        Up next
      </SectionTitle>
      {list.length === 0 ? (
        <EmptyState title="Nothing left to do">All open tasks are done. Enjoy the quiet.</EmptyState>
      ) : (
        <ul>
          {list.map((t) => {
            const due = dueInfo(t.due_date, t.done, today)
            return (
              <li key={t.id} className="flex items-center gap-1 border-b border-gray-1">
                <Checkbox
                  checked={t.done}
                  onChange={() => void taskActions.toggle(t)}
                  label={`Mark “${t.title}” done`}
                />
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                {due && (
                  <span className={`shrink-0 font-sans text-xs ${due.overdue ? 'font-bold underline' : 'text-gray-3'}`}>
                    {due.label}
                  </span>
                )}
                <PriorityBars priority={t.priority} />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function TodayPanel({ today }: { today: string }): React.JSX.Element {
  const events = useData((s) => s.events)
  const hour12 = useData((s) => s.settings.hour12)
  const focusToday = useData((s) => s.focusToday)
  const todays = useMemo(
    () => events.filter((e) => e.date === today).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '')),
    [events, today]
  )
  return (
    <section aria-label="Today">
      <SectionTitle aside={`${focusToday} focus ${focusToday === 1 ? 'session' : 'sessions'}`}>Today</SectionTitle>
      {todays.length === 0 ? (
        <p className="py-2 text-gray-3">No events today.</p>
      ) : (
        <ul>
          {todays.map((e) => (
            <li key={e.id} className="flex min-h-11 items-center gap-4 border-b border-gray-1">
              <span className="tnum w-20 shrink-0 font-sans text-sm text-gray-3">
                {e.time ? formatTime(e.time, hour12) : 'All day'}
              </span>
              <span className="min-w-0 truncate">{e.title}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function QuoteBlock({ today }: { today: string }): React.JSX.Element {
  const q = quoteOfTheDay(new Date(`${today}T12:00:00`))
  return (
    <figure className="border-l-4 border-ink pl-4">
      <blockquote className="text-lg italic leading-snug">“{q.text}”</blockquote>
      <figcaption className="mt-2 font-sans text-sm text-gray-3">— {q.author}</figcaption>
    </figure>
  )
}

export function ClockPage(): React.JSX.Element {
  const today = useToday()
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(320px,1fr)_minmax(340px,1fr)] gap-12 px-10 py-8">
      <div className="flex items-start justify-center border-r-2 border-gray-1 pr-12">
        <ClockHero />
      </div>
      <div className="flex flex-col gap-8">
        <UpNext today={today} />
        <TodayPanel today={today} />
        <QuoteBlock today={today} />
      </div>
    </div>
  )
}
