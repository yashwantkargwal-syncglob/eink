import { formatCountdown } from '@shared/date'
import { APP_PAGES, type AppPage, type Page } from '@shared/types'
import { useCountdown, useNow } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { useData } from '../store/data'
import { dismissToast, navigate, useUi } from '../store/ui'
import {
  AppsIcon,
  CalendarIcon,
  ClockIcon,
  CloseIcon,
  FocusIcon,
  NotesIcon,
  ProgressIcon,
  SettingsIcon,
  TasksIcon
} from './Icons'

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
  const { fmt } = useI18n()
  const now = useNow('minute')
  return <span className="tnum font-sans text-sm font-semibold">{fmt.time(now, hour12)}</span>
}

function SavedIndicator(): React.JSX.Element {
  const pending = useUi((s) => s.pendingSaves)
  const { t } = useI18n()
  // Both labels are laid out invisibly in the same grid cell, so the width fits the longer one
  // in every language and switching between them never shifts the layout.
  return (
    <span className="grid text-end font-sans text-xs text-gray-3">
      <span className="invisible col-start-1 row-start-1" aria-hidden="true">
        {t('common.saving')}
      </span>
      <span className="invisible col-start-1 row-start-1" aria-hidden="true">
        {t('common.saved')}
      </span>
      <span className="col-start-1 row-start-1" role="status" aria-live="polite">
        {pending > 0 ? t('common.saving') : t('common.saved')}
      </span>
    </span>
  )
}

function TimerChip(): React.JSX.Element | null {
  const t = useData((s) => s.timer)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const remaining = useCountdown(t.status === 'running' ? t.endsAt : null, t.remainingMs)
  const i = useI18n()
  if (t.status !== 'running') return null
  const label = i.t(t.mode === 'focus' ? 'status.timerFocus' : 'status.timerBreak')
  return (
    <button
      type="button"
      className="no-drag btn btn-sm tnum h-8 min-h-8 gap-2 px-2.5 font-sans"
      onClick={() => navigate('focus', pageTurn)}
      aria-label={i.t('status.timerAria', { mode: label, time: formatCountdown(remaining) })}
    >
      <span className="h-2 w-2 bg-current" aria-hidden="true" />
      {label} {formatCountdown(remaining)}
    </button>
  )
}

export function StatusBar(): React.JSX.Element {
  const page = useUi((s) => s.page)
  const pageTurn = useData((s) => s.settings.pageTurn)
  // In the PDF reader the status bar shows the book's title.
  const readerBookId = useUi((s) => s.readerBookId)
  const readerTitle = useData((s) =>
    page === 'reader' ? s.books.find((b) => b.id === readerBookId)?.title : undefined
  )
  const { t } = useI18n()
  return (
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b-2 border-ink bg-paper px-4">
      <div className="flex items-center">
        <StatusTime />
      </div>
      <h1 className="max-w-[40vw] truncate text-base font-semibold tracking-wide" aria-live="polite">
        {page === 'reader' && readerTitle ? readerTitle : t(`page.${page}`)}
      </h1>
      <div className="flex items-center justify-end gap-2">
        <TimerChip />
        <SavedIndicator />
        <button
          type="button"
          className="icon-btn h-11"
          aria-label={t('page.settings')}
          aria-pressed={page === 'settings'}
          title={t('status.settingsTitle')}
          onClick={() => navigate('settings', pageTurn)}
        >
          <SettingsIcon />
        </button>
      </div>
    </header>
  )
}

/* ---------------- Tab bar ---------------- */

const TABS: {
  page: Exclude<Page, 'settings' | AppPage>
  key: string
  Icon: (p: { size?: number }) => React.JSX.Element
}[] = [
  { page: 'clock', key: '1', Icon: ClockIcon },
  { page: 'tasks', key: '2', Icon: TasksIcon },
  { page: 'calendar', key: '3', Icon: CalendarIcon },
  { page: 'notes', key: '4', Icon: NotesIcon },
  { page: 'focus', key: '5', Icon: FocusIcon },
  { page: 'progress', key: '6', Icon: ProgressIcon },
  { page: 'apps', key: '7', Icon: AppsIcon }
]

/** The mini apps belong to the Apps tab. */
/** Pages that belong to the Apps tab: the mini apps, and the PDF reader opened from Reading. */
const isAppPage = (p: Page): boolean => p === 'reader' || (APP_PAGES as readonly Page[]).includes(p)

export function TabBar(): React.JSX.Element {
  const page = useUi((s) => s.page)
  const pageTurn = useData((s) => s.settings.pageTurn)
  const { t } = useI18n()
  return (
    <nav aria-label={t('tabs.label')} className="grid h-16 shrink-0 grid-cols-7 border-t-2 border-ink bg-paper">
      {TABS.map(({ page: p, key, Icon }, i) => {
        const active = page === p || (p === 'apps' && isAppPage(page))
        const label = t(`page.${p}`)
        return (
          <button
            key={p}
            type="button"
            aria-current={page === p ? 'page' : active ? 'true' : undefined}
            title={`${label} (${key})`}
            onClick={() => navigate(p, pageTurn)}
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 font-sans text-xs font-semibold ${
              i > 0 ? 'border-s-2 border-ink' : ''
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
  const { t } = useI18n()
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-4" aria-live="polite">
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          className={`pointer-events-auto flex min-h-12 max-w-xl items-center gap-3 border-2 border-ink py-1 ps-4 pe-1 font-sans text-sm ${
            toast.kind === 'error' ? 'bg-paper font-semibold' : 'bg-ink text-paper'
          }`}
        >
          <span className="py-2">
            {toast.kind === 'error' && <span className="me-2 underline">{t('common.error')}</span>}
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
              {t('common.undo')}
            </button>
          )}
          <button
            type="button"
            aria-label={t('common.dismiss')}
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
