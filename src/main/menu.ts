import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import type { Page } from '@shared/types'
import { mt } from './i18n'

export interface MenuDeps {
  navigate: (p: Page) => void
  toggleMini: () => void
  importIcs: () => void
  isDev: boolean
}

/**
 * Standard application menu. Its Edit roles make copy/paste/undo work in inputs on every
 * platform (macOS needs them explicitly). Page accelerators are handled in the renderer.
 * Rebuilt when the language changes.
 */
export function buildAppMenu({ navigate, toggleMini, importIcs, isDev }: MenuDeps): void {
  const isMac = process.platform === 'darwin'

  const fileItems: MenuItemConstructorOptions[] = [
    { label: mt('menu.importIcs'), click: importIcs },
    { label: mt('menu.mini'), click: toggleMini },
    ...(isMac
      ? []
      : ([{ type: 'separator' }, { label: mt('menu.quit'), role: 'quit' }] as MenuItemConstructorOptions[]))
  ]

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { label: mt('menu.settings'), accelerator: 'Cmd+,', click: () => navigate('settings') },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    { label: mt('menu.file'), submenu: fileItems },
    {
      label: mt('menu.edit'),
      submenu: [
        { role: 'undo', label: mt('menu.undo') },
        { role: 'redo', label: mt('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: mt('menu.cut') },
        { role: 'copy', label: mt('menu.copy') },
        { role: 'paste', label: mt('menu.paste') },
        ...(isMac ? ([{ role: 'pasteAndMatchStyle' }] as MenuItemConstructorOptions[]) : []),
        { role: 'delete', label: mt('menu.delete') },
        { role: 'selectAll', label: mt('menu.selectAll') }
      ]
    },
    {
      label: mt('menu.view'),
      submenu: [
        ...(isDev
          ? ([
              { role: 'reload', label: mt('menu.reload') },
              { role: 'forceReload' },
              { role: 'toggleDevTools', label: mt('menu.devtools') },
              { type: 'separator' }
            ] as MenuItemConstructorOptions[])
          : []),
        { role: 'togglefullscreen', label: mt('menu.fullscreen') }
      ]
    },
    {
      label: mt('menu.window'),
      submenu: [
        { role: 'minimize', label: mt('menu.minimize') },
        ...(isMac
          ? ([{ role: 'zoom' }, { role: 'front' }] as MenuItemConstructorOptions[])
          : [{ role: 'close', label: mt('menu.close') } as MenuItemConstructorOptions])
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
