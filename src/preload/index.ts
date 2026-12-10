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
  'update:status',
  'sync:status'
]

const api: PaperboardApi = {
  platform: process.platform,
  tasks: {
    list: () => invoke('tasks:list'),
    create: (input) => invoke('tasks:create', input),
    update: (id, patch) => invoke('tasks:update', id, patch),
    remove: (id) => invoke('tasks:remove', id),
    restore: (tasks) => invoke('tasks:restore', tasks),
    clearCompleted: () => invoke('tasks:clearCompleted'),
    undoRepeat: (before) => invoke('tasks:undoRepeat', before)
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
  habits: {
    list: () => invoke('habits:list'),
    create: (title) => invoke('habits:create', title),
    rename: (id, title) => invoke('habits:rename', id, title),
    remove: (id) => invoke('habits:remove', id),
    restore: (bundle) => invoke('habits:restore', bundle),
    checks: (since) => invoke('habits:checks', since),
    set: (id, date, done) => invoke('habits:set', id, date, done)
  },
  journal: {
    get: (date) => invoke('journal:get', date),
    days: () => invoke('journal:days'),
    save: (date, patch) => invoke('journal:save', date, patch)
  },
  books: {
    list: () => invoke('books:list'),
    create: (input) => invoke('books:create', input),
    update: (id, patch) => invoke('books:update', id, patch),
    remove: (id) => invoke('books:remove', id),
    restore: (list) => invoke('books:restore', list),
    openPdf: (bookId) => invoke('books:openPdf', bookId),
    readPdf: (bookId) => invoke('books:readPdf', bookId),
    unlinkPdf: (bookId) => invoke('books:unlinkPdf', bookId)
  },
  marks: {
    list: (bookId) => invoke('marks:list', bookId),
    create: (input) => invoke('marks:create', input),
    update: (id, patch) => invoke('marks:update', id, patch),
    remove: (id) => invoke('marks:remove', id),
    restore: (list) => invoke('marks:restore', list)
  },
  expenses: {
    list: () => invoke('expenses:list'),
    create: (input) => invoke('expenses:create', input),
    remove: (id) => invoke('expenses:remove', id),
    restore: (list) => invoke('expenses:restore', list)
  },
  countdowns: {
    list: () => invoke('countdowns:list'),
    create: (input) => invoke('countdowns:create', input),
    update: (id, patch) => invoke('countdowns:update', id, patch),
    remove: (id) => invoke('countdowns:remove', id),
    restore: (list) => invoke('countdowns:restore', list)
  },
  sync: {
    status: () => invoke('sync:status'),
    choose: () => invoke('sync:choose'),
    now: () => invoke('sync:now'),
    stop: () => invoke('sync:stop')
  },
  quick: {
    close: () => invoke('quick:close')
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
    setMode: (mode) => invoke('timer:setMode', mode),
    setTask: (taskId) => invoke('timer:setTask', taskId)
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
