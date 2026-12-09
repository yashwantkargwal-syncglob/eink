import { formatCountdown } from '@shared/date'
import type { FocusMode } from '@shared/types'
import { Segmented } from '../components/Controls'
import { useCountdown } from '../hooks/useNow'
import { timer as timerActions, useData } from '../store/data'

const MODES = [
  { value: 'focus', label: 'Focus' },
  { value: 'short', label: 'Short break' },
  { value: 'long', label: 'Long break' }
] as const satisfies readonly { value: FocusMode; label: string }[]

const MODE_NOTE: Record<FocusMode, string> = {
  focus: 'Time to focus',
  short: 'Short break',
  long: 'Long break'
}

const TICKS = 60
const RING_SIZE = 'clamp(200px, calc(100vh - 420px), 300px)'

function Ring({ fraction, children }: { fraction: number; children: React.ReactNode }): React.JSX.Element {
  const done = Math.round(Math.min(1, Math.max(0, fraction)) * TICKS)
  const ticks: React.JSX.Element[] = []
  for (let i = 0; i < TICKS; i++) {
    const a = ((i * 360) / TICKS - 90) * (Math.PI / 180)
    const major = i % 5 === 0
    const filled = i < done
    const r1 = filled ? 118 : major ? 124 : 128
    const r2 = 140
    ticks.push(
      <line
        key={i}
        x1={150 + r1 * Math.cos(a)}
        y1={150 + r1 * Math.sin(a)}
        x2={150 + r2 * Math.cos(a)}
        y2={150 + r2 * Math.sin(a)}
        stroke={filled ? 'var(--pb-ink)' : 'var(--pb-gray-2)'}
        strokeWidth={filled ? 4 : major ? 2.5 : 1.5}
      />
    )
  }
  return (
    // Scales with the window height so the whole page fits at the minimum window size.
    <div className="relative" style={{ width: RING_SIZE, height: RING_SIZE }}>
      <svg viewBox="0 0 300 300" width="100%" height="100%" aria-hidden="true">
        <circle cx={150} cy={150} r={146} fill="none" stroke="var(--pb-ink)" strokeWidth={2} />
        {ticks}
        <circle cx={150} cy={150} r={108} fill="none" stroke="var(--pb-gray-1)" strokeWidth={1.5} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}

export function FocusPage(): React.JSX.Element {
  const t = useData((s) => s.timer)
  const focusToday = useData((s) => s.focusToday)
  const focusMinutes = useData((s) => s.settings.focusMinutes)
  const shortMinutes = useData((s) => s.settings.shortBreakMinutes)
  const remaining = useCountdown(t.status === 'running' ? t.endsAt : null, t.remainingMs)
  const fraction = t.durationMs > 0 ? 1 - remaining / t.durationMs : 0
  const running = t.status === 'running'
  const primaryLabel = running ? 'Pause' : t.status === 'paused' ? 'Resume' : 'Start'
  // After the 4th focus session the long break shows a full row of squares.
  const filledCount = t.mode === 'long' ? 4 : t.cycleCount % 4

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 px-10 py-6" data-testid="focus-page">
      <Segmented label="Timer mode" value={t.mode} options={MODES} onChange={(m) => void timerActions.setMode(m)} />

      <Ring fraction={fraction}>
        <span className="label-caps">{MODE_NOTE[t.mode]}</span>
        <span
          className="tnum mt-1 leading-none font-semibold tracking-tight"
          style={{ fontSize: 'clamp(2.75rem, calc((100vh - 420px) / 4.4), 4.25rem)' }}
          role="timer"
          aria-live="off"
          aria-label={`${formatCountdown(remaining)} remaining`}
        >
          {formatCountdown(remaining)}
        </span>
        <span className="mt-2 font-sans text-sm text-gray-3">
          {t.status === 'paused' ? 'Paused' : running ? 'Running' : 'Ready'}
        </span>
      </Ring>

      <div className="flex gap-3">
        <button
          type="button"
          className="btn btn-primary w-36 text-base"
          onClick={() => void timerActions.toggle()}
          aria-keyshortcuts="Space"
        >
          {primaryLabel}
        </button>
        <button
          type="button"
          className="btn w-28"
          onClick={() => void timerActions.reset()}
          disabled={t.status === 'idle'}
        >
          Reset
        </button>
        <button type="button" className="btn w-28" onClick={() => void timerActions.skip()}>
          Skip
        </button>
      </div>

      <div className="flex flex-col items-center gap-2">
        <div className="flex gap-2" role="img" aria-label={`${filledCount} of 4 focus sessions in this cycle`}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`h-5 w-5 border-2 border-ink ${i < filledCount ? 'bg-ink' : 'bg-paper'}`} />
          ))}
        </div>
        <p className="font-sans text-sm text-gray-3">Long break after 4 focus sessions · {focusToday} done today</p>
        <p className="font-sans text-xs text-gray-2">
          Focus {focusMinutes} min · Short break {shortMinutes} min · Long break {shortMinutes * 3} min · Space to start
          or pause
        </p>
      </div>
    </div>
  )
}
