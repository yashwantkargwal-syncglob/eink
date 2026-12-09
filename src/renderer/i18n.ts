import {
  createFormatter,
  createTranslator,
  describeRule,
  resolveLocale,
  type Formatter,
  type Translator
} from '@shared/i18n'
import type { LanguageSetting, Locale } from '@shared/types'
import { useData } from './store/data'

export interface I18n extends Translator {
  fmt: Formatter
  /** Human description of a repeat rule, e.g. "Weekly on Monday". */
  describe(rrule: string | null, start: string): string
}

const cache = new Map<Locale, I18n>()

function i18nFor(locale: Locale): I18n {
  let i = cache.get(locale)
  if (!i) {
    const tr = createTranslator(locale)
    const fmt = createFormatter(tr)
    i = { ...tr, fmt, describe: (rrule, start) => describeRule(rrule, start, tr, fmt) }
    cache.set(locale, i)
  }
  return i
}

export function localeOf(setting: LanguageSetting): Locale {
  return resolveLocale(setting, navigator.language)
}

/** Translator for the current language. Components re-render when the language changes. */
export function useI18n(): I18n {
  const language = useData((s) => s.settings.language)
  return i18nFor(localeOf(language))
}

/** Translator for code outside React (stores, toasts). */
export function getI18n(): I18n {
  return i18nFor(localeOf(useData.getState().settings.language))
}
