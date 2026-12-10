import { useMemo } from 'react'
import { diffDays, toISODate } from '@shared/date'
import { expandEvents } from '@shared/recurrence'
import { upNext } from '@shared/tasks'
import { AnalogClock } from '../components/AnalogClock'
import { Checkbox, EmptyState, PriorityBars, SectionTitle } from '../components/Controls'
import { RepeatIcon } from '../components/Icons'
import { useNow, useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { quoteOfTheDay } from '../lib/quotes'
import { tasks as taskActions, useData } from '../store/data'
import { navigate } from '../store/ui'

/** The only part of the page that ticks. */
function ClockHero(): React.JSX.Element {
  const face = useData((s) => s.settings.clockFace)
  const seconds = useData((s) => s.settings.secondHand)
  const hour12 = useData((s) => s.settings.hour12)
  const now = useNow(seconds ? 'second' : 'minute')
  const { t, fmt } = useI18n()
  const { main, period, periodFirst } = fmt.timeParts(now, hour12)
  const iso = toISODate(now)
  const suffix = period && <span className="mx-2 align-top text-2xl font-semibold">{period}</span>
  return (
    <section aria-label={t('clock.aria')} className="flex flex-col items-center gap-6">
      <AnalogClock
        time={now}
        face={face}
        seconds={seconds}
        size="clamp(220px, calc(100vh - 470px), 300px)"
        label={t('clock.analogAria', { time: fmt.time(now, hour12) })}
      />
      <div className="text-center">
        <p className="tnum text-[4.25rem] leading-none font-semibold tracking-tight" aria-live="off">
          {periodFirst && suffix}
          {main}
          {!periodFirst && suffix}
        </p>
        <p className="mt-3 text-xl">{fmt.weekdayLong(iso)}</p>
        <p className="text-gray-3">
          {fmt.dayMonth(iso)} {now.getFullYear()}
        </p>
      </div>
    </section>
  )
}

function UpNext({ today }: { today: string }): React.JSX.Element {
  const allTasks = useData((s) => s.tasks)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const list = useMemo(() => upNext(allTasks, today, 3), [allTasks, today])
  const { t, fmt } = useI18n()
  return (
    <section aria-label={t('clock.upNext')}>
      <SectionTitle
        aside={
          <button
            type="button"
            className="cursor-pointer underline underline-offset-2 hover:no-underline"
            onClick={() => navigate('tasks', pageTurn)}
          >
            {t('clock.allTasks')}
          </button>
        }
      >
        {t('clock.upNext')}
      </SectionTitle>
      {list.length === 0 ? (
        <EmptyState title={t('clock.nothingLeft')}>{t('clock.nothingLeftHint')}</EmptyState>
      ) : (
        <ul>
          {list.map((task) => {
            const due = fmt.due(task.due_date, task.done, today)
            return (
              <li key={task.id} className="flex items-center gap-1 border-b border-gray-1">
                <Checkbox
                  checked={task.done}
                  onChange={() => void taskActions.toggle(task)}
                  label={t('task.markDone', { title: task.title })}
                />
                <span className="min-w-0 flex-1 truncate">{task.title}</span>
                {due && (
                  <span className={`shrink-0 font-sans text-xs ${due.overdue ? 'font-bold underline' : 'text-gray-3'}`}>
                    {due.label}
                  </span>
                )}
                <PriorityBars priority={task.priority} />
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
  const todays = useMemo(() => expandEvents(events, today, today), [events, today])
  const { t, tn, fmt } = useI18n()
  return (
    <section aria-label={t('clock.today')}>
      <SectionTitle aside={tn('clock.focusSessions', focusToday)}>{t('clock.today')}</SectionTitle>
      {todays.length === 0 ? (
        <p className="py-2 text-gray-3">{t('clock.noEvents')}</p>
      ) : (
        <ul>
          {todays.map(({ event: e, recurring }) => (
            <li key={e.id} className="flex min-h-11 items-center gap-4 border-b border-gray-1">
              <span className="tnum w-24 shrink-0 font-sans text-sm text-gray-3">
                {e.time ? fmt.time(e.time, hour12) : t('common.allDay')}
              </span>
              <span className="min-w-0 flex-1 truncate">{e.title}</span>
              {recurring && (
                <span className="shrink-0 text-gray-2" title={t('calendar.repeating')}>
                  <RepeatIcon size={16} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Countdowns marked "Show on Clock", the next three. */
function CountdownList({ today }: { today: string }): React.JSX.Element | null {
  const all = useData((s) => s.countdowns)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const { t, tn, fmt } = useI18n()
  const list = useMemo(() => all.filter((c) => c.on_clock && c.date >= today).slice(0, 3), [all, today])
  if (list.length === 0) return null
  return (
    <section aria-label={t('page.countdowns')}>
      <SectionTitle
        aside={
          <button
            type="button"
            className="cursor-pointer underline underline-offset-2 hover:no-underline"
            onClick={() => navigate('countdowns', pageTurn)}
          >
            {t('clock.allCountdowns')}
          </button>
        }
      >
        {t('page.countdowns')}
      </SectionTitle>
      <ul>
        {list.map((c) => {
          const n = diffDays(today, c.date)
          return (
            <li
              key={c.id}
              className="flex min-h-11 items-center gap-4 border-b border-gray-1"
              data-testid="clock-countdown"
            >
              <span className="tnum w-24 shrink-0 font-sans text-sm font-semibold">
                {n === 0 ? t('common.today') : tn('countdowns.daysLeft', n)}
              </span>
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              <span className="shrink-0 font-sans text-xs text-gray-3">{fmt.shortDate(c.date, today)}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function QuoteBlock({ today }: { today: string }): React.JSX.Element {
  const q = quoteOfTheDay(new Date(`${today}T12:00:00`))
  return (
    <figure className="border-s-4 border-ink ps-4">
      <blockquote className="text-lg italic leading-snug">“{q.text}”</blockquote>
      <figcaption className="mt-2 font-sans text-sm text-gray-3">— {q.author}</figcaption>
    </figure>
  )
}

export function ClockPage(): React.JSX.Element {
  const today = useToday()
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(320px,1fr)_minmax(340px,1fr)] gap-12 px-10 py-8">
      <div className="flex items-start justify-center border-e-2 border-gray-1 pe-12">
        <ClockHero />
      </div>
      <div className="flex flex-col gap-8">
        <UpNext today={today} />
        <TodayPanel today={today} />
        <CountdownList today={today} />
        <QuoteBlock today={today} />
      </div>
    </div>
  )
}
