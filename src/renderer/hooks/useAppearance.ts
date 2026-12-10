import { useEffect, useState } from 'react'
import { htmlLang, RTL_LOCALES } from '@shared/i18n'
import type { ResolvedTheme, Settings } from '@shared/types'
import { localeOf } from '../i18n'

function systemDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** Applies theme, typeface, text size and language to <html>. Returns the resolved theme. */
export function useAppearance(settings: Settings): ResolvedTheme {
  const [dark, setDark] = useState(systemDark)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => setDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const resolved: ResolvedTheme = settings.theme === 'system' ? (dark ? 'night' : 'paper') : settings.theme

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolved
    root.dataset.font = settings.typeface
    root.dataset.size = settings.textSize
    const locale = localeOf(settings.language)
    root.lang = htmlLang(locale)
    root.dir = RTL_LOCALES.has(locale) ? 'rtl' : 'ltr'
  }, [resolved, settings.typeface, settings.textSize, settings.language])

  return resolved
}
