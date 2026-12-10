import { flushSync } from 'react-dom'
import { create } from 'zustand'
import type { Page, PageTurn } from '@shared/types'

export type Overlay = 'ink' | 'paper' | 'partial' | null

export interface Toast {
  id: number
  message: string
  kind: 'info' | 'error'
  undo?: () => void
}

interface UiState {
  page: Page
  /** Page to return to when settings close. */
  previousPage: Page
  overlay: Overlay
  toast: Toast | null
  pendingSaves: number
  /** Bumped to ask a page to focus an input (e.g. N = new task). */
  focusRequest: { target: 'task-input' | 'task-search'; nonce: number } | null
  /** The day the Journal opens at (set by "Open journal" in the Calendar). */
  journalDate: string | null
  /** The book open in the PDF reader. */
  readerBookId: number | null
}

export const useUi = create<UiState>(() => ({
  page: 'clock',
  previousPage: 'clock',
  overlay: null,
  toast: null,
  pendingSaves: 0,
  focusRequest: null,
  journalDate: null,
  readerBookId: null
}))

/* ------------------------------------------------------------------
   E-paper refresh. Timings follow the spec: ink 80 ms → paper 80 ms → done.
   The page is swapped while the overlay is fully opaque, so the old page is
   unmounted before the new page is ever painted. Nothing else is layered.
   ------------------------------------------------------------------ */

export const FLASH_INK_MS = 80
export const FLASH_PAPER_MS = 80
export const PARTIAL_MS = 70

let refreshToken = 0
let refreshTimers: number[] = []

function clearRefreshTimers(): void {
  for (const t of refreshTimers) window.clearTimeout(t)
  refreshTimers = []
}

function later(fn: () => void, ms: number): void {
  refreshTimers.push(window.setTimeout(fn, ms))
}

function commit(partial: Partial<UiState>): void {
  // flushSync makes React commit to the DOM now, so overlay and page change land in one paint.
  flushSync(() => useUi.setState(partial))
}

/** Runs a refresh. `swap` (if given) is applied while the screen is fully covered. */
export function refresh(mode: PageTurn, swap?: Partial<UiState>): void {
  clearRefreshTimers()
  const token = ++refreshToken
  const alive = (): boolean => token === refreshToken

  if (mode === 'instant') {
    commit({ ...swap, overlay: null })
    return
  }
  if (mode === 'partial') {
    commit({ ...swap, overlay: 'partial' })
    later(() => alive() && commit({ overlay: null }), PARTIAL_MS)
    return
  }
  commit({ overlay: 'ink' })
  later(() => {
    if (!alive()) return
    commit({ ...swap, overlay: 'paper' })
    later(() => alive() && commit({ overlay: null }), FLASH_PAPER_MS)
  }, FLASH_INK_MS)
}

export function navigate(to: Page, mode: PageTurn): void {
  const { page } = useUi.getState()
  if (to === page) return
  const swap: Partial<UiState> = { page: to }
  if (to === 'settings') swap.previousPage = page
  refresh(mode, swap)
}

export function closeSettings(mode: PageTurn): void {
  const { page, previousPage } = useUi.getState()
  if (page !== 'settings') return
  navigate(previousPage === 'settings' ? 'clock' : previousPage, mode)
}

/** Opens the Journal at a date. */
export function openJournal(date: string, mode: PageTurn): void {
  useUi.setState({ journalDate: date })
  navigate('journal', mode)
}

/** Opens a book's PDF in the reader. */
export function openReader(bookId: number, mode: PageTurn): void {
  useUi.setState({ readerBookId: bookId })
  navigate('reader', mode)
}

export function requestFocus(target: 'task-input' | 'task-search'): void {
  useUi.setState({ focusRequest: { target, nonce: Date.now() } })
}

/* ------------------------------------------------------------------
   Toasts
   ------------------------------------------------------------------ */

let toastSeq = 0
let toastTimer: number | null = null

export function showToast(message: string, opts: { kind?: Toast['kind']; undo?: () => void; ms?: number } = {}): void {
  const id = ++toastSeq
  if (toastTimer) window.clearTimeout(toastTimer)
  useUi.setState({ toast: { id, message, kind: opts.kind ?? 'info', undo: opts.undo } })
  toastTimer = window.setTimeout(() => dismissToast(id), opts.ms ?? 5000)
}

export function dismissToast(id?: number): void {
  const cur = useUi.getState().toast
  if (!cur || (id !== undefined && cur.id !== id)) return
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = null
  useUi.setState({ toast: null })
}

/* ------------------------------------------------------------------
   "Saved" indicator
   ------------------------------------------------------------------ */

export function beginSave(): void {
  useUi.setState((s) => ({ pendingSaves: s.pendingSaves + 1 }))
}

export function endSave(): void {
  useUi.setState((s) => ({ pendingSaves: Math.max(0, s.pendingSaves - 1) }))
}
