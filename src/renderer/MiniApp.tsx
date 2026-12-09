import { useEffect, useMemo, useRef } from 'react'
import { formatCountdown, toISODate } from '@shared/date'
import { expandEvents } from '@shared/recurrence'
import { AnalogClock } from './components/AnalogClock'
import { CloseIcon } from './components/Icons'
import { useAppearance } from './hooks/useAppearance'
import { useCountdown, useNow } from './hooks/useNow'
import { useI18n } from './i18n'
import { api } from './lib/api'
import { loadAll, setSettingsState, setTimerState, useData } from './store/data'

/** The always-on-top mini clock window: time, focus timer and the next event today. */
export function MiniApp(): React.JSX.Element | null {
  const ready = useData((s) => s.ready)
  const settings = useData((s) => s.settings)
  const events = useData((s) => s.events)
  const timer = useData((s) => s.timer)
  useAppearance(settings)
  const { t, fmt } = useI18n()
  const now = useNow(settings.secondHand ? 'second' : 'minute')
  const remaining = useCountdown(timer.status === 'running' ? timer.endsAt : null, timer.remainingMs)
  const shown = useRef(false)

  useEffect(() => {
    void loadAll()
    const offs = [
      api.on('timer:state', setTimerState),
      api.on('settings:changed', setSettingsState),
      api.on('data:changed', () => void loadAll())
    ]
    return () => offs.forEach((off) => off())
  }, [])

  useEffect(() => {
    if (ready && !shown.current) {
      shown.current = true
      requestAnimationFrame(() => void api.app.ready())
    }
  }, [ready])

  const today = toISODate(now)
  const minuteKey = Math.floor(now.getTime() / 60_000)
  const next = useMemo(() => {
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    return expandEvents(events, today, today).find((o) => o.event.time === null || o.event.time >= hhmm) ?? null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, today, minuteKey])

  if (!ready) return null

  const timerOn = timer.status !== 'idle'
  const modeLabel = t(timer.mode === 'focus' ? 'status.timerFocus' : 'status.timerBreak')

  return (
    <div
      className="relative flex h-full select-none items-center gap-3 border-2 border-ink bg-paper pl-3 pr-9 text-ink"
      aria-label={t('mini.label')}
    >
      <AnalogClock
        time={now}
        face={settings.clockFace}
        seconds={settings.secondHand}
        size={112}
        label={t('clock.analogAria', { time: fmt.time(now, settings.hour12) })}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="tnum text-3xl leading-none font-semibold">{fmt.time(now, settings.hour12)}</p>
        <p className="truncate font-sans text-xs text-gray-3">{fmt.shortDate(today)}</p>
        {timerOn && (
          <p
            className="tnum mt-1 w-fit border-2 border-ink px-1.5 font-sans text-sm font-semibold"
            data-testid="mini-timer"
          >
            {modeLabel} {formatCountdown(remaining)}
            {timer.status === 'paused' ? ' ‖' : ''}
          </p>
        )}
        <p className="mt-1 line-clamp-3 font-sans text-xs leading-tight">
          {next
            ? t('mini.next', {
                title: `${next.event.time ? `${fmt.time(next.event.time, settings.hour12)} ` : ''}${next.event.title}`
              })
            : t('mini.nothing')}
        </p>
      </div>
      <button
        type="button"
        className="no-drag icon-btn absolute right-0 top-0"
        aria-label={t('mini.close')}
        title={t('mini.close')}
        onClick={() => void api.mini.close()}
      >
        <CloseIcon size={16} />
      </button>
    </div>
  )
}
