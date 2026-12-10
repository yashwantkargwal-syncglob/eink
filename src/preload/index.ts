import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { IpcChannel, IpcContract, IpcEventName, IpcEvents, PaperboardApi } from '@shared/types'

function invoke<K extends IpcChannel>(channel: K, ...args: IpcContract[K]['args']): Promise<IpcContract[K]['result']> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcContract[K]['result']>
}

const EVENTS: readonly IpcEventName[] = [
  'timer:state',
  'timer:finished',
  'window:fullscreen',
  'app:navigate',
  'data:changed',
  'settings:changed',
  'mini:open',
  'update:status'
]

const api: PaperboardApi = {
  platform: process.platform,
  tasks: {
    list: () => invoke('tasks:list'),
    create: (input) => invoke('tasks:create', input),
    update: (id, patch) => invoke('tasks:update', id, patch),
    remove: (id) => invoke('tasks:remove', id),
    restore: (tasks) => invoke('tasks:restore', tasks),
    clearCompleted: () => invoke('tasks:clearCompleted')
  },
  events: {
    list: () => invoke('events:list'),
    create: (input) => invoke('events:create', input),
    update: (id, patch) => invoke('events:update', id, patch),
    updateOccurrence: (id, date, scope, patch) => invoke('events:updateOccurrence', id, date, scope, patch),
    remove: (id) => invoke('events:remove', id),
    removeOccurrence: (id, date, scope) => invoke('events:removeOccurrence', id, date, scope),
    restore: (events) => invoke('events:restore', events),
    importIcs: () => invoke('events:importIcs'),
    exportIcs: () => invoke('events:exportIcs')
  },
  subscriptions: {
    list: () => invoke('subs:list'),
    add: (input) => invoke('subs:add', input),
    remove: (id) => invoke('subs:remove', id),
    sync: (id) => invoke('subs:sync', id)
  },
  notes: {
    list: () => invoke('notes:list'),
    create: (input = {}) => invoke('notes:create', input),
    update: (id, patch) => invoke('notes:update', id, patch),
    remove: (id) => invoke('notes:remove', id),
    restore: (notes) => invoke('notes:restore', notes)
  },
  focus: {
    list: (sinceIso) => invoke('focus:list', sinceIso)
  },
  checkins: {
    list: (sinceDate) => invoke('checkins:list', sinceDate),
    set: (eventId, date, status) => invoke('checkins:set', eventId, date, status)
  },
  progress: {
    get: (from, to) => invoke('progress:get', from, to)
  },
  settings: {
    get: () => invoke('settings:get'),
    set: (patch) => invoke('settings:set', patch)
  },
  timer: {
    get: () => invoke('timer:get'),
    toggle: () => invoke('timer:toggle'),
    reset: () => invoke('timer:reset'),
    skip: () => invoke('timer:skip'),
    setMode: (mode) => invoke('timer:setMode', mode)
  },
  data: {
    export: () => invoke('data:export'),
    import: () => invoke('data:import'),
    reset: () => invoke('data:reset'),
    openFolder: () => invoke('data:openFolder')
  },
  window: {
    setFullScreen: (on) => invoke('window:setFullScreen', on),
    isFullScreen: () => invoke('window:isFullScreen')
  },
  mini: {
    toggle: () => invoke('mini:toggle'),
    isOpen: () => invoke('mini:isOpen'),
    close: () => invoke('mini:close')
  },
  update: {
    status: () => invoke('update:status'),
    check: () => invoke('update:check'),
    install: () => invoke('update:install')
  },
  app: {
    ready: () => invoke('app:ready'),
    info: () => invoke('app:info')
  },
  on(event, listener) {
    if (!EVENTS.includes(event)) throw new Error(`Unknown event ${String(event)}`)
    const wrapped = (_e: IpcRendererEvent, payload: IpcEvents[typeof event]): void => listener(payload)
    ipcRenderer.on(event, wrapped)
    return () => {
      ipcRenderer.removeListener(event, wrapped)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
