import { app } from 'electron'
import { createTranslator, resolveLocale, type MessageKey, type Params, type Translator } from '@shared/i18n'
import type { LanguageSetting } from '@shared/types'

/** Translator for strings shown by the main process: tray, menus, dialogs, notifications. */
let current: Translator = createTranslator('en')

export function setMainLanguage(setting: LanguageSetting): boolean {
  const next = resolveLocale(setting, app.getLocale())
  if (next === current.locale) return false
  current = createTranslator(next)
  return true
}

export function mt(key: MessageKey, params?: Params): string {
  return current.t(key, params)
}

export function mainTranslator(): Translator {
  return current
}
