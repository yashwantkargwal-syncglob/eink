import { useEffect, useMemo, useState } from 'react'
import { addDays, parseISODate } from '@shared/date'
import {
  focusByTask,
  percentChange,
  periodRange,
  shiftPeriod,
  streak,
  summarize,
  totalOfFirstDays,
  unanswered,
  type DayStats,
  type Period
} from '@shared/progress'
import { WEEKDAY_CODES } from '@shared/recurrence'
import type { ProgressData } from '@shared/types'
import { EmptyState, SectionTitle, Segmented } from '../components/Controls'
import { ChevronLeft, ChevronRight } from '../components/Icons'
import { useNow, useToday } from '../hooks/useNow'
import { useI18n, type I18n } from '../i18n'
import { api, call } from '../lib/api'
import { checkins as checkinActions, useData } from '../store/data'

/** History older than this is not needed: the streak is counted within it. */
const STREAK_DAYS = 400
/** "Did these happen?" looks back this many days. */
const REVIEW_DAYS = 14
const REVIEW_SHOWN = 8
const CHART_HEIGHT = 160

const EMPTY: ProgressData = { completions: [], checkins: [], focus: [], habits: [] }
const TOP_TASKS = 6

function duration(i: I18n, minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? i.t('progress.hoursMinutes', { h, m }) : i.t('progress.minutes', { m })
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-1 border-2 border-ink px-4 py-3">
      <span className="label-caps break-words">{label}</span>
      <span className="font-sans text-2xl leading-tight font-semibold">{value}</span>
      {note && <span className="font-sans text-xs text-gray-3">{note}</span>}
    </div>
  )
}

/**
 * Things done per day as one series of ink bars (the app is grayscale, so the split into tasks,
 * events and focus sessions is in the tooltip and the screen-reader table, not in shades).
 */
function DayChart({ days, today }: { days: DayStats[]; today: string }): React.JSX.Element {
  const i = useI18n()
  const [active, setActive] = useState<string | null>(null)
  const max = Math.max(1, ...days.map((d) => d.total))
  const peak = days.reduce<DayStats | null>(
    (best, d) => (d.total > 0 && (!best || d.total > best.total) ? d : best),
    null
  )
  const week = days.length <= 7
  const label = (d: DayStats): string =>
    i.t('progress.dayAria', {
      date: i.fmt.shortDate(d.date, today),
      tasks: d.tasks,
      events: d.events,
      focus: d.focus,
      habits: d.habits
    })

  return (
    <figure className="m-0" aria-label={i.t('progress.chartAria')}>
      <div className="relative flex gap-[2px] border-b-2 border-ink" style={{ height: CHART_HEIGHT }}>
        {/* One hairline at the top of the scale, labelled with its value. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-gray-1" aria-hidden="true" />
        <span
          className="tnum pointer-events-none absolute -top-5 end-0 font-sans text-xs text-gray-2"
          aria-hidden="true"
        >
          {max}
        </span>
        {days.map((d) => {
          const h = Math.round((d.total / max) * (CHART_HEIGHT - 8))
          const shown = active === d.date
          return (
            <div
              key={d.date}
              className="relative flex min-w-0 flex-1 cursor-default flex-col justify-end outline-offset-2 hover:bg-gray-1"
              tabIndex={0}
              role="img"
              aria-label={label(d)}
              onMouseEnter={() => setActive(d.date)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(d.date)}
              onBlur={() => setActive(null)}
              data-testid="progress-bar"
            >
              {peak === d && (
                <span className="tnum mb-0.5 text-center font-sans text-xs font-semibold" aria-hidden="true">
                  {d.total}
                </span>
              )}
              {h > 0 && <span className="mx-auto block w-full max-w-10 bg-ink" style={{ height: h }} />}
              {shown && (
                <div
                  className="absolute bottom-full start-1/2 z-10 mb-2 w-max max-w-56 -translate-x-1/2 border-2 border-ink bg-paper px-3 py-2 font-sans text-xs rtl:translate-x-1/2"
                  role="presentation"
                  aria-hidden="true"
                >
                  <p className="font-semibold">{i.fmt.shortDate(d.date, today)}</p>
                  <p>
                    {i.t('progress.legendTasks')}: <span className="tnum">{d.tasks}</span>
                  </p>
                  <p>
                    {i.t('progress.legendEvents')}: <span className="tnum">{d.events}</span>
                  </p>
                  <p>
                    {i.t('progress.legendFocus')}: <span className="tnum">{d.focus}</span>
                  </p>
                  <p>
                    {i.t('progress.legendHabits')}: <span className="tnum">{d.habits}</span>
                  </p>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="mt-1 flex gap-[2px]" aria-hidden="true">
        {days.map((d) => {
          const date = parseISODate(d.date)
          return (
            <span
              key={d.date}
              className={`tnum min-w-0 flex-1 truncate text-center font-sans text-xs ${
                d.date === today ? 'font-semibold text-ink underline' : d.date > today ? 'text-gray-2' : 'text-gray-3'
              }`}
            >
              {week ? i.fmt.weekdayName(WEEKDAY_CODES[date.getDay()]!, 'short') : date.getDate()}
            </span>
          )
        })}
      </div>
      {/* The same numbers as a table, for screen readers. */}
      <table className="sr-only">
        <caption>{i.t('progress.chartTitle')}</caption>
        <thead>
          <tr>
            <th scope="col">{i.t('event.date')}</th>
            <th scope="col">{i.t('progress.legendTasks')}</th>
            <th scope="col">{i.t('progress.legendEvents')}</th>
            <th scope="col">{i.t('progress.legendFocus')}</th>
            <th scope="col">{i.t('progress.legendHabits')}</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th scope="row">{i.fmt.shortDate(d.date, today)}</th>
              <td>{d.tasks}</td>
              <td>{d.events}</td>
              <td>{d.focus}</td>
              <td>{d.habits}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

/** Focus time per task as horizontal ink bars, each labelled with its time. */
function TaskFocusList({ data, from, to }: { data: ProgressData; from: string; to: string }): React.JSX.Element {
  const i = useI18n()
  const list = useMemo(() => focusByTask(data, from, to), [data, from, to])
  const shown = list.slice(0, TOP_TASKS)
  const max = Math.max(1, ...shown.map((x) => x.minutes))
  return (
    <section>
      <SectionTitle>{i.t('progress.byTask')}</SectionTitle>
      {shown.length === 0 ? (
        <p className="py-1 font-sans text-sm text-gray-3" data-testid="by-task-none">
          {i.t('progress.byTaskNone')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((x) => (
            <li
              key={`${x.task_id}:${x.title}`}
              className="grid grid-cols-[minmax(8rem,14rem)_1fr_auto] items-center gap-3"
              data-testid="by-task-row"
            >
              <span className="truncate text-sm">{x.title}</span>
              <span className="h-4" aria-hidden="true">
                <span className="block h-full bg-ink" style={{ width: `${(x.minutes / max) * 100}%`, minWidth: 2 }} />
              </span>
              <span className="tnum min-w-24 text-end font-sans text-sm">
                {duration(i, x.minutes)}
                <span className="ms-2 text-xs text-gray-3">{i.tn('progress.sessions', x.sessions)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ReviewList({ today }: { today: string }): React.JSX.Element {
  const i = useI18n()
  const events = useData((s) => s.events)
  const answers = useData((s) => s.checkins)
  const hour12 = useData((s) => s.settings.hour12)
  const now = useNow('minute')
  const list = useMemo(() => unanswered(events, answers, now, REVIEW_DAYS), [events, answers, now])
  const shown = list.slice(0, REVIEW_SHOWN)

  return (
    <section>
      <SectionTitle>{i.t('progress.review')}</SectionTitle>
      <p className="mb-2 font-sans text-sm text-gray-3">{i.t('progress.reviewHint')}</p>
      {list.length === 0 ? (
        <p className="py-1 text-gray-3" data-testid="review-none">
          {i.t('progress.reviewNone')}
        </p>
      ) : (
        <ul>
          {shown.map(({ event: e, date }) => {
            const when = `${i.fmt.relativeDay(date, today)} · ${
              e.time
                ? `${i.fmt.time(e.time, hour12)}${e.end_time ? `–${i.fmt.time(e.end_time, hour12)}` : ''}`
                : i.t('common.allDay')
            }`
            const title = e.title || i.t('common.noTitle')
            return (
              <li
                key={`${e.id}:${date}`}
                className="flex min-h-11 flex-wrap items-center gap-3 border-b border-gray-1 py-1"
                data-testid="review-row"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{title}</span>
                  <span className="font-sans text-xs text-gray-3">{when}</span>
                </span>
                <span className="flex gap-2" role="group" aria-label={title}>
                  <button type="button" className="btn btn-sm" onClick={() => void checkinActions.set(e, date, 'done')}>
                    {i.t('event.statusDone')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void checkinActions.set(e, date, 'missed')}
                  >
                    {i.t('event.statusMissed')}
                  </button>
                </span>
              </li>
            )
          })}
          {list.length > REVIEW_SHOWN && (
            <li className="py-2 font-sans text-sm text-gray-3">
              {i.tn('progress.reviewMore', list.length - REVIEW_SHOWN)}
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

export function ProgressPage(): React.JSX.Element {
  const i = useI18n()
  const today = useToday()
  const weekStart = useData((s) => s.settings.weekStart)
  // Reload when anything that counts changes (here or in another window).
  const tasks = useData((s) => s.tasks)
  const answers = useData((s) => s.checkins)
  const focusToday = useData((s) => s.focusToday)
  const habitChecks = useData((s) => s.habitChecks)
  const [period, setPeriod] = useState<Period>('week')
  const [anchor, setAnchor] = useState(today)
  const [data, setData] = useState<ProgressData>(EMPTY)

  const range = periodRange(period, anchor, weekStart)
  const prev = shiftPeriod(period, range.from, -1, weekStart)
  const isCurrent = range.from <= today && today <= range.to
  const lo = prev.from < addDays(today, -STREAK_DAYS) ? prev.from : addDays(today, -STREAK_DAYS)
  const hi = range.to > today ? range.to : today

  useEffect(() => {
    let live = true
    void call(() => api.progress.get(lo, hi)).then((d) => {
      if (live && d) setData(d)
    })
    return () => {
      live = false
    }
  }, [lo, hi, tasks, answers, focusToday, habitChecks])

  const now = summarize(data, range.from, range.to, today)
  const before = summarize(data, prev.from, prev.to, today)
  // A period in progress is compared with the same number of days of the one before.
  const beforeTotal = isCurrent ? totalOfFirstDays(before, now.elapsedDays) : before.total
  const change = percentChange(now.total, beforeTotal)
  const comparison =
    change === null
      ? i.t('progress.vsNone')
      : change > 0
        ? i.t('progress.vsUp', { pct: change })
        : change < 0
          ? i.t('progress.vsDown', { pct: -change })
          : i.t('progress.vsSame')
  const days = streak(data, today)

  const title =
    period === 'month'
      ? `${i.fmt.monthName(parseISODate(range.from).getMonth())} ${range.from.slice(0, 4)}`
      : `${i.fmt.dayMonth(range.from)} – ${i.fmt.dayMonth(range.to)}`

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 px-10 py-8" data-testid="progress-page">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label={i.t('progress.periodLabel')}
          value={period}
          size="sm"
          options={[
            { value: 'week', label: i.t('progress.week') },
            { value: 'month', label: i.t('progress.month') }
          ]}
          onChange={setPeriod}
        />
        <div className="flex items-center">
          <button
            type="button"
            className="icon-btn rtl:-scale-x-100"
            aria-label={i.t('progress.prev')}
            title={i.t('progress.prev')}
            onClick={() => setAnchor(prev.from)}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="icon-btn rtl:-scale-x-100"
            aria-label={i.t('progress.next')}
            title={i.t('progress.next')}
            onClick={() => setAnchor(shiftPeriod(period, range.from, 1, weekStart).from)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <h2 className="text-xl font-semibold" data-testid="progress-title">
          {title}
        </h2>
        {!isCurrent && (
          <button type="button" className="btn btn-sm ms-auto" onClick={() => setAnchor(today)}>
            {i.t('progress.now')}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <p className="font-sans text-5xl leading-none font-semibold" data-testid="progress-total">
          {i.tn('progress.done', now.total)}
        </p>
        <p className="font-sans text-sm text-gray-3">
          {comparison} · {i.t('progress.focused', { time: duration(i, now.focusMinutes) })}
          {now.habitChecks > 0 && ` · ${i.tn('progress.habitsDone', now.habitChecks)}`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label={i.t('progress.eventsDone')}
          value={i.t('progress.eventsOf', { done: now.eventsDone, total: now.eventsDone + now.eventsMissed })}
          note={now.rate === null ? i.t('progress.noRate') : i.t('progress.rate', { pct: Math.round(now.rate * 100) })}
        />
        <Tile label={i.t('progress.tasksDone')} value={String(now.tasksDone)} />
        <Tile
          label={i.t('progress.focusTime')}
          value={duration(i, now.focusMinutes)}
          note={i.tn('progress.sessions', now.focusSessions)}
        />
        <Tile
          label={i.t('progress.streak')}
          value={i.tn('progress.days', days)}
          note={i.t('progress.activeDays', { active: now.activeDays, total: now.elapsedDays })}
        />
      </div>

      <section>
        <SectionTitle>{i.t('progress.chartTitle')}</SectionTitle>
        {now.total === 0 && !isCurrent ? (
          <EmptyState title={i.t('progress.emptyTitle')}>
            <p className="max-w-md font-sans text-sm text-gray-3">{i.t('progress.emptyHint')}</p>
          </EmptyState>
        ) : (
          <div className="pt-6">
            <DayChart days={now.days} today={today} />
            {now.total === 0 && (
              <p className="mt-4 max-w-xl font-sans text-sm text-gray-3" data-testid="progress-empty">
                {i.t('progress.emptyHint')}
              </p>
            )}
          </div>
        )}
      </section>

      <TaskFocusList data={data} from={range.from} to={range.to} />

      <ReviewList today={today} />
    </div>
  )
}
