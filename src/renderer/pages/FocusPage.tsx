import { useMemo } from 'react'
import { formatCountdown } from '@shared/date'
import { sortTasks, titleWithoutTags } from '@shared/tasks'
import type { FocusMode } from '@shared/types'
import { Segmented } from '../components/Controls'
import { useCountdown } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { timer as timerActions, useData } from '../store/data'

const MODE_NOTE = { focus: 'focus.noteFocus', short: 'focus.short', long: 'focus.long' } as const satisfies Record<
  FocusMode,
  string
>

const TICKS = 60
const RING_SIZE = 'clamp(180px, calc(100vh - 470px), 300px)'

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

/** "Working on": the task the focus sessions count towards (shown in Progress). */
function TaskPicker(): React.JSX.Element {
  const i = useI18n()
  const taskId = useData((s) => s.timer.taskId)
  const all = useData((s) => s.tasks)
  const options = useMemo(
    () => sortTasks(all.filter((x) => x.parent_id === null && (!x.done || x.id === taskId))),
    [all, taskId]
  )
  return (
    <label className="flex items-center gap-2 font-sans text-sm">
      <span className="text-gray-3">{i.t('focus.workingOn')}</span>
      <select
        className="field h-9 min-h-9 w-72 max-w-[50vw]"
        value={taskId ?? ''}
        onChange={(e) => void timerActions.setTask(e.target.value ? Number(e.target.value) : null)}
        data-testid="focus-task"
      >
        <option value="">{i.t('focus.noTask')}</option>
        {options.map((x) => (
          <option key={x.id} value={x.id}>
            {titleWithoutTags(x.title)}
          </option>
        ))}
      </select>
    </label>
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
  const i = useI18n()
  const modes = [
    { value: 'focus', label: i.t('focus.focus') },
    { value: 'short', label: i.t('focus.short') },
    { value: 'long', label: i.t('focus.long') }
  ] as const satisfies readonly { value: FocusMode; label: string }[]
  const primaryLabel = i.t(running ? 'focus.pause' : t.status === 'paused' ? 'focus.resume' : 'focus.start')
  // After the 4th focus session the long break shows a full row of squares.
  const filledCount = t.mode === 'long' ? 4 : t.cycleCount % 4

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 px-10 py-6" data-testid="focus-page">
      <Segmented
        label={i.t('focus.modeLabel')}
        value={t.mode}
        options={modes}
        onChange={(m) => void timerActions.setMode(m)}
      />
      <TaskPicker />

      <Ring fraction={fraction}>
        <span className="label-caps">{i.t(MODE_NOTE[t.mode])}</span>
        <span
          className="tnum mt-1 leading-none font-semibold tracking-tight"
          style={{ fontSize: 'clamp(2.5rem, calc((100vh - 470px) / 4.4), 4.25rem)' }}
          role="timer"
          aria-live="off"
          aria-label={i.t('focus.remaining', { time: formatCountdown(remaining) })}
        >
          {formatCountdown(remaining)}
        </span>
        <span className="mt-2 font-sans text-sm text-gray-3">
          {i.t(t.status === 'paused' ? 'focus.paused' : running ? 'focus.running' : 'focus.ready')}
        </span>
      </Ring>

      <div className="flex gap-3">
        <button
          type="button"
          className="btn btn-primary min-w-36 text-base"
          onClick={() => void timerActions.toggle()}
          aria-keyshortcuts="Space"
        >
          {primaryLabel}
        </button>
        <button
          type="button"
          className="btn min-w-28"
          onClick={() => void timerActions.reset()}
          disabled={t.status === 'idle'}
        >
          {i.t('focus.reset')}
        </button>
        <button type="button" className="btn min-w-28" onClick={() => void timerActions.skip()}>
          {i.t('focus.skip')}
        </button>
      </div>

      <div className="flex flex-col items-center gap-2">
        <div className="flex gap-2" role="img" aria-label={i.t('focus.cycleAria', { count: filledCount })}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`h-5 w-5 border-2 border-ink ${i < filledCount ? 'bg-ink' : 'bg-paper'}`} />
          ))}
        </div>
        <p className="font-sans text-sm text-gray-3">{i.t('focus.info', { count: focusToday })}</p>
        <p className="font-sans text-xs text-gray-2">
          {i.t('focus.lengths', { focus: focusMinutes, short: shortMinutes, long: shortMinutes * 3 })}
        </p>
      </div>
    </div>
  )
}
