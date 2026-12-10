import { useEffect, useRef } from 'react'
import type { Page } from '@shared/types'
import { PaperGrain, RefreshOverlay, StatusBar, TabBar, TitleBar, ToastHost } from './components/Shell'
import { useAppearance } from './hooks/useAppearance'
import { useShortcuts } from './hooks/useShortcuts'
import { api } from './lib/api'
import { AppsPage } from './pages/AppsPage'
import { CalendarPage } from './pages/CalendarPage'
import { CountdownsPage } from './pages/CountdownsPage'
import { ExpensesPage } from './pages/ExpensesPage'
import { HabitsPage } from './pages/HabitsPage'
import { JournalPage } from './pages/JournalPage'
import { ReaderPage } from './pages/ReaderPage'
import { ReadingPage } from './pages/ReadingPage'
import { ClockPage } from './pages/ClockPage'
import { FocusPage } from './pages/FocusPage'
import { NotesPage } from './pages/NotesPage'
import { ProgressPage } from './pages/ProgressPage'
import { SettingsPage } from './pages/SettingsPage'
import { TasksPage } from './pages/TasksPage'
import {
  loadAll,
  refreshFocusToday,
  setFullscreenState,
  setMiniOpen,
  setSettingsState,
  setSyncState,
  setTimerState,
  useData
} from './store/data'
import { navigate, refresh, useUi } from './store/ui'

function renderPage(page: Page): React.JSX.Element {
  switch (page) {
    case 'clock':
      return <ClockPage />
    case 'tasks':
      return <TasksPage />
    case 'calendar':
      return <CalendarPage />
    case 'notes':
      return <NotesPage />
    case 'focus':
      return <FocusPage />
    case 'progress':
      return <ProgressPage />
    case 'apps':
      return <AppsPage />
    case 'habits':
      return <HabitsPage />
    case 'journal':
      return <JournalPage />
    case 'reading':
      return <ReadingPage />
    case 'reader':
      return <ReaderPage />
    case 'expenses':
      return <ExpensesPage />
    case 'countdowns':
      return <CountdownsPage />
    case 'settings':
      return <SettingsPage />
  }
}

/**
 * The page viewport. Exactly one page is mounted. `key={page}` remounts the scroll
 * container on every page change, so the new page always starts at the top and no
 * element of the previous page can survive. Solid paper background, no opacity.
 */
function PageViewport(): React.JSX.Element {
  const page = useUi((s) => s.page)
  return (
    <main
      key={page}
      id="page"
      data-page={page}
      className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-paper"
      tabIndex={-1}
    >
      {renderPage(page)}
    </main>
  )
}

export function App(): React.JSX.Element | null {
  const ready = useData((s) => s.ready)
  const settings = useData((s) => s.settings)
  useAppearance(settings)
  useShortcuts()
  const shown = useRef(false)

  useEffect(() => {
    void loadAll()
    const offs = [
      api.on('timer:state', (t) => setTimerState(t)),
      api.on('timer:finished', () => {
        // End of a session: a full refresh of the whole screen, unless refresh is set to instant.
        const mode = useData.getState().settings.pageTurn
        refresh(mode === 'instant' ? 'instant' : 'full')
        void refreshFocusToday()
      }),
      api.on('window:fullscreen', (on) => setFullscreenState(on)),
      api.on('app:navigate', (p) => navigate(p, useData.getState().settings.pageTurn)),
      api.on('data:changed', () => void loadAll()),
      api.on('settings:changed', (s) => setSettingsState(s)),
      api.on('mini:open', (open) => setMiniOpen(open)),
      api.on('sync:status', (st) => setSyncState(st))
    ]
    return () => offs.forEach((off) => off())
  }, [])

  // Show the native window only after the theme is applied, so there is no flash of the wrong theme.
  useEffect(() => {
    if (ready && !shown.current) {
      shown.current = true
      requestAnimationFrame(() => void api.app.ready())
    }
  }, [ready])

  if (!ready) return null

  return (
    <div className="flex h-full flex-col bg-paper text-ink">
      <TitleBar />
      <StatusBar />
      <PageViewport />
      <TabBar />
      <ToastHost />
      <PaperGrain />
      <RefreshOverlay />
    </div>
  )
}
