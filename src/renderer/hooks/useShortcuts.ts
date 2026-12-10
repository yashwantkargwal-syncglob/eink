import { useEffect } from 'react'
import { APP_PAGES, type Page } from '@shared/types'
import { api } from '../lib/api'
import { timer, useData } from '../store/data'
import { closeSettings, navigate, requestFocus, useUi } from '../store/ui'

export const PAGE_KEYS: Record<string, Page> = {
  '1': 'clock',
  '2': 'tasks',
  '3': 'calendar',
  '4': 'notes',
  '5': 'focus',
  '6': 'progress',
  '7': 'apps'
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function isInteractive(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return !!target.closest('button, a, [role="button"], [role="checkbox"], summary')
}

/** Global keyboard shortcuts. Ignored while typing in inputs (except Ctrl/Cmd+F). */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing) return
      const mod = e.ctrlKey || e.metaKey
      const pageTurn = useData.getState().settings.pageTurn
      const page = useUi.getState().page

      // Ctrl/Cmd+F: search tasks, works from anywhere.
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        navigate('tasks', pageTurn)
        requestFocus('task-search')
        return
      }

      if (mod || e.altKey) return
      if (isTyping(e.target)) return
      // A modal dialog (event editor, repeat options) handles its own keys.
      if (document.querySelector('dialog[open]')) return

      if (e.key in PAGE_KEYS) {
        e.preventDefault()
        navigate(PAGE_KEYS[e.key], pageTurn)
        return
      }
      switch (e.key) {
        case ',':
          e.preventDefault()
          navigate('settings', pageTurn)
          return
        case 'Escape':
          if (page === 'settings') {
            e.preventDefault()
            closeSettings(pageTurn)
          } else if (page === 'reader') {
            // Esc in the PDF reader goes back to the reading list.
            e.preventDefault()
            navigate('reading', pageTurn)
          } else if ((APP_PAGES as readonly Page[]).includes(page)) {
            // Esc in a mini app goes back to the Apps page.
            e.preventDefault()
            navigate('apps', pageTurn)
          }
          return
        case 'n':
        case 'N':
          e.preventDefault()
          navigate('tasks', pageTurn)
          requestFocus('task-input')
          return
        case 'm':
        case 'M':
          e.preventDefault()
          void api.mini.toggle()
          return
        case ' ':
          // Space on a focused button presses that button; don't also toggle the timer.
          if (page === 'focus' && !isInteractive(e.target)) {
            e.preventDefault()
            void timer.toggle()
          }
          return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
