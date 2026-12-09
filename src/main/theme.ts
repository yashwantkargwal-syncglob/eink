import { nativeTheme } from 'electron'
import type { ResolvedTheme, ThemeSetting } from '@shared/types'

export const PALETTE = {
  paper: { paper: '#ecebe4', ink: '#1c1c1c' },
  night: { paper: '#1b1b1a', ink: '#dddcd5' }
} as const

/** Makes nativeTheme follow the setting so window chrome and prefers-color-scheme agree. */
export function applyThemeSource(theme: ThemeSetting): void {
  nativeTheme.themeSource = theme === 'system' ? 'system' : theme === 'night' ? 'dark' : 'light'
}

export function resolveTheme(theme: ThemeSetting): ResolvedTheme {
  applyThemeSource(theme)
  return nativeTheme.shouldUseDarkColors ? 'night' : 'paper'
}
