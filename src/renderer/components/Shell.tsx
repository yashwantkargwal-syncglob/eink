import { formatCountdown, formatTime } from '@shared/date'
import type { Page } from '@shared/types'
import { useCountdown, useNow } from '../hooks/useNow'
import { useData } from '../store/data'
import { dismissToast, navigate, useUi } from '../store/ui'
import { CalendarIcon, ClockIcon, CloseIcon, FocusIcon, NotesIcon, SettingsIcon, TasksIcon } from './Icons'

const PAGE_TITLES: Record<Page, string> = {
  clock: 'Clock',
  tasks: 'Tasks',
  calendar: 'Calendar',
  notes: 'Notes',
  focus: 'Focus',
  settings: 'Settings'
}

/* ---------------- Title bar ---------------- */

/** Frameless, draggable strip in the paper colour. Leaves room for native window controls. */
export function TitleBar(): React.JSX.Element {
  const isMac = window.api.platform === 'darwin'
  return (
    <div
      className="drag flex h-9 shrink-0 items-center justify-center bg-paper"
      style={{ paddingLeft: isMac ? 80 : 12, paddingRight: isMac ? 12 : 150 }}
    >
      <span className="label-caps text-[0.625rem] text-gray-2">Paperboard</span>
    </div>
  )
}

/* ---------------- Status bar ---------------- */

function StatusTime(): React.JSX.Element {
  const hour12 = useData((s) => s.settings.hour12)
  const now = useNow('minute')
  return <span className="tnum font-sans text-sm font-semibold">{formatTime(now, hour12)}</span>
}

function SavedIndicator(): React.JSX.Element {
  const pending = useUi((s) => s.pendingSaves)
  // Fixed width so the label never shifts the layout.
  return (
    <span className="w-[4.5rem] text-right font-sans text-xs text-gray-3" role="status" aria-live="polite">
      {pending > 0 ? 'Saving…' : 'Saved'}
    </span>
  )
}

function TimerChip(): React.JSX.Element | null {
  const t = useData((s) => s.timer)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const remaining = useCountdown(t.status === 'running' ? t.endsAt : null, t.remainingMs)
  if (t.status !== 'running') return null
  const label = t.mode === 'focus' ? 'Focus' : 'Break'
  return (
    <button
      type="button"
      className="no-drag btn btn-sm tnum h-8 min-h-8 gap-2 px-2.5 font-sans"
      onClick={() => navigate('focus', pageTurn)}
      aria-label={`${label} timer, ${formatCountdown(remaining)} left. Open Focus.`}
    >
      <span className="h-2 w-2 bg-current" aria-hidden="true" />
      {label} {formatCountdown(remaining)}
    </button>
  )
}

export function StatusBar(): React.JSX.Element {
  const page = useUi((s) => s.page)
  const pageTurn = useData((s) => s.settings.pageTurn)
  return (
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b-2 border-ink bg-paper px-4">
      <div className="flex items-center">
        <StatusTime />
      </div>
      <h1 className="text-base font-semibold tracking-wide" aria-live="polite">
        {PAGE_TITLES[page]}
      </h1>
      <div className="flex items-center justify-end gap-2">
        <TimerChip />
        <SavedIndicator />
        <button
          type="button"
          className="icon-btn h-11"
          aria-label="Settings"
          aria-pressed={page === 'settings'}
          title="Settings ( , )"
          onClick={() => navigate('settings', pageTurn)}
        >
          <SettingsIcon />
        </button>
      </div>
    </header>
  )
}

/* ---------------- Tab bar ---------------- */

const TABS: { page: Page; label: string; key: string; Icon: (p: { size?: number }) => React.JSX.Element }[] = [
  { page: 'clock', label: 'Clock', key: '1', Icon: ClockIcon },
  { page: 'tasks', label: 'Tasks', key: '2', Icon: TasksIcon },
  { page: 'calendar', label: 'Calendar', key: '3', Icon: CalendarIcon },
  { page: 'notes', label: 'Notes', key: '4', Icon: NotesIcon },
  { page: 'focus', label: 'Focus', key: '5', Icon: FocusIcon }
]

export function TabBar(): React.JSX.Element {
  const page = useUi((s) => s.page)
  const pageTurn = useData((s) => s.settings.pageTurn)
  return (
    <nav aria-label="Pages" className="grid h-16 shrink-0 grid-cols-5 border-t-2 border-ink bg-paper">
      {TABS.map(({ page: p, label, key, Icon }, i) => {
        const active = page === p
        return (
          <button
            key={p}
            type="button"
            aria-current={active ? 'page' : undefined}
            title={`${label} (${key})`}
            onClick={() => navigate(p, pageTurn)}
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 font-sans text-xs font-semibold ${
              i > 0 ? 'border-l-2 border-ink' : ''
            } ${active ? 'bg-ink text-paper' : 'bg-paper text-ink hover:bg-gray-1'}`}
          >
            <Icon size={22} />
            <span>{label}</span>
          </button>
        )
      })}
    </nav>
  )
}

/* ---------------- Refresh overlay ---------------- */

/** The e-paper refresh flash. Rendered only while active, above everything. */
export function RefreshOverlay(): React.JSX.Element | null {
  const overlay = useUi((s) => s.overlay)
  if (!overlay) return null
  const style =
    overlay === 'ink'
      ? { background: 'var(--pb-ink)' }
      : overlay === 'paper'
        ? { background: 'var(--pb-paper)' }
        : { background: 'var(--pb-gray-1)', opacity: 0.55 }
  return (
    <div
      data-testid="refresh-overlay"
      data-overlay={overlay}
      className="fixed inset-0 z-50"
      style={style}
      aria-hidden="true"
    />
  )
}

/* ---------------- Grain ---------------- */

export function PaperGrain(): React.JSX.Element | null {
  const on = useData((s) => s.settings.grain)
  return on ? <div className="paper-grain" aria-hidden="true" /> : null
}

/* ---------------- Toast ---------------- */

export function ToastHost(): React.JSX.Element {
  const toast = useUi((s) => s.toast)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-4" aria-live="polite">
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          className={`pointer-events-auto flex min-h-12 max-w-xl items-center gap-3 border-2 border-ink py-1 pl-4 pr-1 font-sans text-sm ${
            toast.kind === 'error' ? 'bg-paper font-semibold' : 'bg-ink text-paper'
          }`}
        >
          <span className="py-2">
            {toast.kind === 'error' && <span className="mr-2 underline">Error:</span>}
            {toast.message}
          </span>
          {toast.undo && (
            <button
              type="button"
              className="h-10 min-w-11 cursor-pointer border-2 border-current px-3 font-bold hover:bg-paper hover:text-ink"
              onClick={() => {
                toast.undo?.()
                dismissToast(toast.id)
              }}
            >
              Undo
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            className={`flex h-10 w-10 cursor-pointer items-center justify-center ${
              toast.kind === 'error' ? 'hover:bg-ink hover:text-paper' : 'hover:bg-paper hover:text-ink'
            }`}
            onClick={() => dismissToast(toast.id)}
          >
            <CloseIcon size={18} />
          </button>
        </div>
      )}
    </div>
  )
}
