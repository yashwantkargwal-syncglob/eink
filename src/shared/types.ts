/* Types shared by the main process, the preload script and the renderer. */

export type Priority = 1 | 2 | 3

export interface Task {
  id: number
  title: string
  done: boolean
  priority: Priority
  /** YYYY-MM-DD or null */
  due_date: string | null
  created_at: string
  updated_at: string
}

export interface TaskCreate {
  title: string
  priority?: Priority
  due_date?: string | null
}

export interface TaskUpdate {
  title?: string
  done?: boolean
  priority?: Priority
  due_date?: string | null
}

export interface CalendarEvent {
  id: number
  /** YYYY-MM-DD */
  date: string
  /** HH:MM, null = all day */
  time: string | null
  title: string
  created_at: string
}

export interface EventCreate {
  date: string
  time?: string | null
  title: string
}

export interface EventUpdate {
  date?: string
  time?: string | null
  title?: string
}

export interface Note {
  id: number
  title: string
  body: string
  updated_at: string
}

export interface NoteCreate {
  title?: string
  body?: string
}

export interface NoteUpdate {
  title?: string
  body?: string
}

export type FocusMode = 'focus' | 'short' | 'long'

export interface FocusSession {
  id: number
  mode: FocusMode
  started_at: string
  ended_at: string
  completed: boolean
}

export type FocusSessionCreate = Omit<FocusSession, 'id'>

/* ---------- Settings ---------- */

export type ThemeSetting = 'system' | 'paper' | 'night'
export type ResolvedTheme = 'paper' | 'night'
export type Typeface = 'serif' | 'sans' | 'mono'
export type TextSize = 's' | 'm' | 'l'
export type PageTurn = 'full' | 'partial' | 'instant'
export type ClockFace = 'classic' | 'roman' | 'minimal'
export type WeekStart = 'mon' | 'sun'
export type FocusMinutes = 15 | 25 | 50
export type ShortBreakMinutes = 5 | 10

export interface Settings {
  theme: ThemeSetting
  typeface: Typeface
  textSize: TextSize
  grain: boolean
  pageTurn: PageTurn
  clockFace: ClockFace
  hour12: boolean
  secondHand: boolean
  weekStart: WeekStart
  focusMinutes: FocusMinutes
  shortBreakMinutes: ShortBreakMinutes
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  typeface: 'serif',
  textSize: 'm',
  grain: true,
  pageTurn: 'full',
  clockFace: 'classic',
  hour12: false,
  secondHand: false,
  weekStart: 'mon',
  focusMinutes: 25,
  shortBreakMinutes: 5
}

/** Every allowed value of every setting. Used for IPC validation in main and by the settings UI. */
export const SETTING_VALUES: { [K in keyof Settings]: readonly Settings[K][] } = {
  theme: ['system', 'paper', 'night'],
  typeface: ['serif', 'sans', 'mono'],
  textSize: ['s', 'm', 'l'],
  grain: [true, false],
  pageTurn: ['full', 'partial', 'instant'],
  clockFace: ['classic', 'roman', 'minimal'],
  hour12: [false, true],
  secondHand: [false, true],
  weekStart: ['mon', 'sun'],
  focusMinutes: [15, 25, 50],
  shortBreakMinutes: [5, 10]
}

/* ---------- Focus timer ---------- */

export type TimerStatus = 'idle' | 'running' | 'paused'

export interface TimerState {
  mode: FocusMode
  status: TimerStatus
  /** Epoch ms when the running session ends (only while running). */
  endsAt: number | null
  /** Remaining ms when paused or idle. */
  remainingMs: number
  /** Full length of the current mode in ms. */
  durationMs: number
  /** Focus sessions completed in the current cycle of 4. */
  cycleCount: number
  /** ISO timestamp of the first start of the current session. */
  startedAt: string | null
}

export interface TimerFinished {
  mode: FocusMode
  next: FocusMode
}

/* ---------- Data / backup ---------- */

export interface BackupData {
  app: 'paperboard'
  version: 1
  exported_at: string
  tasks: Task[]
  events: CalendarEvent[]
  notes: Note[]
  focus_sessions: FocusSession[]
  settings: Settings
}

export interface BackupCounts {
  tasks: number
  events: number
  notes: number
  focus_sessions: number
}

export interface ExportResult {
  canceled: boolean
  path?: string
}

export interface ImportResult {
  canceled: boolean
  counts?: BackupCounts
}

export interface AppInfo {
  version: string
  dataPath: string
  platform: string
}

export type Page = 'clock' | 'tasks' | 'calendar' | 'notes' | 'focus' | 'settings'

/* ---------- IPC contract ---------- */

/** Request/response channels: renderer → main via ipcRenderer.invoke / ipcMain.handle. */
export interface IpcContract {
  'tasks:list': { args: []; result: Task[] }
  'tasks:create': { args: [TaskCreate]; result: Task }
  'tasks:update': { args: [number, TaskUpdate]; result: Task }
  'tasks:remove': { args: [number]; result: Task | null }
  'tasks:restore': { args: [Task[]]; result: Task[] }
  'tasks:clearCompleted': { args: []; result: Task[] }

  'events:list': { args: []; result: CalendarEvent[] }
  'events:create': { args: [EventCreate]; result: CalendarEvent }
  'events:update': { args: [number, EventUpdate]; result: CalendarEvent }
  'events:remove': { args: [number]; result: CalendarEvent | null }
  'events:restore': { args: [CalendarEvent[]]; result: CalendarEvent[] }

  'notes:list': { args: []; result: Note[] }
  'notes:create': { args: [NoteCreate]; result: Note }
  'notes:update': { args: [number, NoteUpdate]; result: Note }
  'notes:remove': { args: [number]; result: Note | null }
  'notes:restore': { args: [Note[]]; result: Note[] }

  'focus:list': { args: [string]; result: FocusSession[] }

  'settings:get': { args: []; result: Settings }
  'settings:set': { args: [Partial<Settings>]; result: Settings }

  'timer:get': { args: []; result: TimerState }
  'timer:toggle': { args: []; result: TimerState }
  'timer:reset': { args: []; result: TimerState }
  'timer:skip': { args: []; result: TimerState }
  'timer:setMode': { args: [FocusMode]; result: TimerState }

  'data:export': { args: []; result: ExportResult }
  'data:import': { args: []; result: ImportResult }
  'data:reset': { args: []; result: void }
  'data:openFolder': { args: []; result: void }

  'window:setFullScreen': { args: [boolean]; result: boolean }
  'window:isFullScreen': { args: []; result: boolean }

  'app:ready': { args: []; result: void }
  'app:info': { args: []; result: AppInfo }
}

export type IpcChannel = keyof IpcContract

/** Push events: main → renderer via webContents.send. */
export interface IpcEvents {
  'timer:state': TimerState
  'timer:finished': TimerFinished
  'window:fullscreen': boolean
  'app:navigate': Page
  'data:changed': null
}

export type IpcEventName = keyof IpcEvents

type Unsubscribe = () => void

/** The API exposed on `window.api` by the preload script. */
export interface PaperboardApi {
  platform: string
  tasks: {
    list(): Promise<Task[]>
    create(input: TaskCreate): Promise<Task>
    update(id: number, patch: TaskUpdate): Promise<Task>
    remove(id: number): Promise<Task | null>
    restore(tasks: Task[]): Promise<Task[]>
    clearCompleted(): Promise<Task[]>
  }
  events: {
    list(): Promise<CalendarEvent[]>
    create(input: EventCreate): Promise<CalendarEvent>
    update(id: number, patch: EventUpdate): Promise<CalendarEvent>
    remove(id: number): Promise<CalendarEvent | null>
    restore(events: CalendarEvent[]): Promise<CalendarEvent[]>
  }
  notes: {
    list(): Promise<Note[]>
    create(input?: NoteCreate): Promise<Note>
    update(id: number, patch: NoteUpdate): Promise<Note>
    remove(id: number): Promise<Note | null>
    restore(notes: Note[]): Promise<Note[]>
  }
  focus: {
    list(sinceIso: string): Promise<FocusSession[]>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  timer: {
    get(): Promise<TimerState>
    toggle(): Promise<TimerState>
    reset(): Promise<TimerState>
    skip(): Promise<TimerState>
    setMode(mode: FocusMode): Promise<TimerState>
  }
  data: {
    export(): Promise<ExportResult>
    import(): Promise<ImportResult>
    reset(): Promise<void>
    openFolder(): Promise<void>
  }
  window: {
    setFullScreen(on: boolean): Promise<boolean>
    isFullScreen(): Promise<boolean>
  }
  app: {
    ready(): Promise<void>
    info(): Promise<AppInfo>
  }
  on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): Unsubscribe
}
