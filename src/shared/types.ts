/* Types shared by the main process, the preload script and the renderer. */

export type Priority = 1 | 2 | 3

export interface Task {
  id: number
  title: string
  done: boolean
  priority: Priority
  /** YYYY-MM-DD or null */
  due_date: string | null
  /** RFC 5545 RRULE (without "RRULE:"). Ticking a repeating task moves it to its next date. */
  rrule: string | null
  /** Set for a subtask: the id of its parent task (one level only). */
  parent_id: number | null
  created_at: string
  updated_at: string
}

export interface TaskCreate {
  title: string
  priority?: Priority
  due_date?: string | null
  rrule?: string | null
  parent_id?: number | null
}

export interface TaskUpdate {
  title?: string
  done?: boolean
  priority?: Priority
  due_date?: string | null
  rrule?: string | null
}

export interface CalendarEvent {
  id: number
  /** YYYY-MM-DD. For a repeating event this is the first occurrence. */
  date: string
  /** HH:MM, null = all day */
  time: string | null
  /** HH:MM, optional end time on the same day */
  end_time: string | null
  title: string
  location: string
  /** RFC 5545 RRULE value (without the "RRULE:" prefix), null = does not repeat. */
  rrule: string | null
  /** Occurrence dates (YYYY-MM-DD) removed from a repeating event. */
  exdates: string[]
  /** iCalendar UID for imported events, used to update instead of duplicate on re-import. */
  uid: string | null
  /** Set for events that come from a linked calendar (read-only in the app). */
  subscription_id: number | null
  created_at: string
}

export interface EventCreate {
  date: string
  time?: string | null
  end_time?: string | null
  title: string
  location?: string
  rrule?: string | null
}

export interface EventUpdate {
  date?: string
  time?: string | null
  end_time?: string | null
  title?: string
  location?: string
  rrule?: string | null
}

/** A linked calendar (e.g. Google Calendar's secret iCal address), synced one way into the app. */
export interface Subscription {
  id: number
  name: string
  url: string
  /** ISO timestamp of the last successful sync. */
  last_sync: string | null
  /** Message of the last failed sync, cleared by a successful one. */
  last_error: string | null
  event_count: number
  created_at: string
}

export interface SubscriptionCreate {
  name: string
  url: string
}

/** Which occurrences of a repeating event an edit or delete applies to (like Google Calendar). */
export type EditScope = 'this' | 'following' | 'all'

/** One concrete occurrence of an event on a date. */
export interface Occurrence {
  event: CalendarEvent
  date: string
  recurring: boolean
}

export interface Note {
  id: number
  title: string
  body: string
  /** Pinned notes are listed first. */
  pinned: boolean
  updated_at: string
}

export interface NoteCreate {
  title?: string
  body?: string
}

export interface NoteUpdate {
  title?: string
  body?: string
  pinned?: boolean
}

export type FocusMode = 'focus' | 'short' | 'long'

export interface FocusSession {
  id: number
  mode: FocusMode
  started_at: string
  ended_at: string
  completed: boolean
  /** The task the session was spent on, if one was chosen. */
  task_id: number | null
  /** The task's title at the time (kept when the task is deleted). */
  task_title: string | null
}

export type FocusSessionCreate = Omit<FocusSession, 'id'>

/* ---------- Mini apps ---------- */

export interface Habit {
  id: number
  title: string
  created_at: string
}

/** A habit ticked off on a date. */
export interface HabitCheck {
  habit_id: number
  date: string
}

/** A deleted habit with its history, for Undo. */
export interface HabitBundle {
  habit: Habit
  dates: string[]
}

export type Mood = 1 | 2 | 3 | 4 | 5

/** One journal entry per day. */
export interface JournalEntry {
  date: string
  mood: Mood | null
  body: string
  updated_at: string
}

export interface JournalUpdate {
  mood?: Mood | null
  body?: string
}

/** A day that has an entry, for marking days in the journal's date strip. */
export interface JournalDay {
  date: string
  mood: Mood | null
}

export type BookStatus = 'want' | 'reading' | 'done'

export interface Book {
  id: number
  title: string
  author: string
  total_pages: number
  current_page: number
  status: BookStatus
  /** YYYY-MM-DD when it was finished. */
  finished_on: string | null
  /** Full path of the book's PDF on this computer, or null. Only main sets it, from a file dialog. */
  file_path: string | null
  created_at: string
  updated_at: string
}

/** A book with its marks, as removed (so Undo can put both back). */
export interface BookBundle {
  book: Book
  marks: BookMark[]
}

/* ---------- marks in a book's PDF ---------- */

/** x, y, width, height as fractions (0–1) of the page, from its top-left corner. */
export type MarkRect = [number, number, number, number]
/** x, y as fractions (0–1) of the page. */
export type MarkPoint = [number, number]

export type MarkKind = 'highlight' | 'ink' | 'note'
export const MARK_KINDS: readonly MarkKind[] = ['highlight', 'ink', 'note']

/** Where a mark is on its page. */
export type MarkShape =
  { kind: 'highlight'; rects: MarkRect[] } | { kind: 'ink'; points: MarkPoint[] } | { kind: 'note'; at: MarkPoint }

export type BookMark = MarkShape & {
  id: number
  book_id: number
  /** 1-based page number. */
  page: number
  /** The highlighted words, if any. */
  quote: string
  /** What the reader wrote: the note, or a comment on a highlight or drawing. */
  text: string
  created_at: string
  updated_at: string
}

export type BookMarkCreate = MarkShape & {
  book_id: number
  page: number
  quote?: string
  text?: string
}

export interface BookMarkUpdate {
  text: string
}

/** Result of reading a book's PDF from disk. */
export type PdfReadResult =
  | { ok: true; data: Uint8Array; name: string }
  | { ok: false; reason: 'none' | 'missing' | 'too-big' | 'unreadable'; name: string | null }

export interface BookCreate {
  title: string
  author?: string
  total_pages?: number
  status?: BookStatus
}

export interface BookUpdate {
  title?: string
  author?: string
  total_pages?: number
  current_page?: number
  status?: BookStatus
}

/** Money going out ('expense') or coming in ('income'). */
export type ExpenseKind = 'expense' | 'income'
export const EXPENSE_KINDS: readonly ExpenseKind[] = ['expense', 'income']

export type SpendCategory = 'food' | 'transport' | 'shopping' | 'bills' | 'health' | 'fun' | 'education' | 'other'
export type IncomeCategory = 'salary' | 'business' | 'freelance' | 'gift' | 'interest' | 'refund' | 'other'
/** A category of either kind; 'other' is shared by both. */
export type ExpenseCategory = SpendCategory | IncomeCategory
export const INCOME_CATEGORIES: readonly IncomeCategory[] = [
  'salary',
  'business',
  'freelance',
  'gift',
  'interest',
  'refund',
  'other'
]
export const EXPENSE_CATEGORIES: readonly SpendCategory[] = [
  'food',
  'transport',
  'shopping',
  'bills',
  'health',
  'fun',
  'education',
  'other'
]

export interface Expense {
  id: number
  kind: ExpenseKind
  date: string
  /** In minor units (paise, cents). */
  amount: number
  category: ExpenseCategory
  note: string
  created_at: string
}

export interface ExpenseCreate {
  /** Defaults to 'expense'. */
  kind?: ExpenseKind
  date: string
  amount: number
  category: ExpenseCategory
  note?: string
}

export interface Countdown {
  id: number
  title: string
  date: string
  /** Also shown on the Clock page. */
  on_clock: boolean
  created_at: string
}

export interface CountdownCreate {
  title: string
  date: string
  on_clock?: boolean
}

export interface CountdownUpdate {
  title?: string
  date?: string
  on_clock?: boolean
}

/* ---------- Sync folder ---------- */

export interface SyncStatus {
  /** The folder (e.g. inside OneDrive or Google Drive); null = sync is off. */
  folder: string | null
  last_sync: string | null
  last_error: string | null
  /** A copy of local data saved before another device's data replaced it. */
  last_conflict: string | null
}

/* ---------- Progress ---------- */

/** Whether one occurrence of an event happened, answered from a notification or the app. */
export type CheckinStatus = 'done' | 'missed'

export interface EventCheckin {
  /** Null once the event itself was deleted: the answer still counts in Progress. */
  event_id: number | null
  /** The occurrence date, YYYY-MM-DD. */
  date: string
  /** The event title when the answer was given. */
  title: string
  status: CheckinStatus
  updated_at: string
}

/** One task being ticked off. Kept when the task is deleted or cleared, so Progress stays right. */
export interface TaskCompletion {
  task_id: number | null
  title: string
  done_at: string
}

export interface ProgressData {
  completions: TaskCompletion[]
  checkins: EventCheckin[]
  focus: FocusSession[]
  habits: HabitCheck[]
}

/* ---------- Settings ---------- */

export type ThemeSetting = 'system' | 'paper' | 'night'
export type ResolvedTheme = 'paper' | 'night'
export type Typeface = 'serif' | 'sans' | 'mono' | 'hand' | 'book' | 'typewriter' | 'easy' | 'rounded'
export type TextSize = 's' | 'm' | 'l'
export type PageTurn = 'full' | 'partial' | 'instant'
export type ClockFace = 'classic' | 'roman' | 'minimal'
export type WeekStart = 'mon' | 'sun'
export type FocusMinutes = 15 | 25 | 50
export type ShortBreakMinutes = 5 | 10
export type Locale =
  'en' | 'hi' | 'hinglish' | 'bn' | 'mr' | 'te' | 'ta' | 'gu' | 'ur' | 'kn' | 'or' | 'ml' | 'pa' | 'as'
export type LanguageSetting = 'system' | Locale
/** Minutes before an event starts; 'off' = no reminder. */
export type EventReminder = 'off' | 0 | 5 | 10 | 15 | 30
export type Currency = 'INR' | 'USD' | 'EUR' | 'GBP'

export interface Settings {
  theme: ThemeSetting
  language: LanguageSetting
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
  autoUpdate: boolean
  eventReminder: EventReminder
  /** Ask "Was it completed?" when an event ends. */
  eventCheckin: boolean
  /** Sunday-evening notification with the week's numbers. */
  weeklyReview: boolean
  /** Ctrl+Shift+Space opens a small "add task" box from anywhere. */
  quickAdd: boolean
  currency: Currency
  /** PDF reader: show two pages side by side, like an open book. */
  pdfSpread: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  language: 'system',
  typeface: 'serif',
  textSize: 'm',
  grain: true,
  pageTurn: 'full',
  clockFace: 'classic',
  hour12: false,
  secondHand: false,
  weekStart: 'mon',
  focusMinutes: 25,
  shortBreakMinutes: 5,
  autoUpdate: true,
  eventReminder: 10,
  eventCheckin: true,
  weeklyReview: true,
  quickAdd: true,
  currency: 'INR',
  pdfSpread: false
}

/** Every allowed value of every setting. Used for IPC validation in main and by the settings UI. */
export const SETTING_VALUES: { [K in keyof Settings]: readonly Settings[K][] } = {
  theme: ['system', 'paper', 'night'],
  language: ['system', 'en', 'hi', 'hinglish', 'bn', 'mr', 'te', 'ta', 'gu', 'ur', 'kn', 'or', 'ml', 'pa', 'as'],
  typeface: ['serif', 'sans', 'mono', 'hand', 'book', 'typewriter', 'easy', 'rounded'],
  textSize: ['s', 'm', 'l'],
  grain: [true, false],
  pageTurn: ['full', 'partial', 'instant'],
  clockFace: ['classic', 'roman', 'minimal'],
  hour12: [false, true],
  secondHand: [false, true],
  weekStart: ['mon', 'sun'],
  focusMinutes: [15, 25, 50],
  shortBreakMinutes: [5, 10],
  autoUpdate: [true, false],
  eventReminder: ['off', 0, 5, 10, 15, 30],
  eventCheckin: [true, false],
  weeklyReview: [true, false],
  quickAdd: [true, false],
  currency: ['INR', 'USD', 'EUR', 'GBP'],
  pdfSpread: [false, true]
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
  /** The task this session is spent on (focus sessions only). */
  taskId: number | null
}

export interface TimerFinished {
  mode: FocusMode
  next: FocusMode
}

/* ---------- Updates ---------- */

export type UpdateState =
  'disabled' | 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'

export interface UpdateStatus {
  state: UpdateState
  version?: string
  percent?: number
  message?: string
}

/* ---------- Data / backup ---------- */

export interface BackupData {
  app: 'paperboard'
  version: 1 | 2 | 3 | 4 | 5 | 6
  exported_at: string
  tasks: Task[]
  events: CalendarEvent[]
  notes: Note[]
  focus_sessions: FocusSession[]
  settings: Settings
  /** Linked calendars (their events are downloaded again after an import). */
  subscriptions: SubscriptionCreate[]
  /** Progress history (version 4+). Older backups rebuild it from the tasks that are done. */
  task_completions: TaskCompletion[]
  event_checkins: EventCheckin[]
  /** Mini apps (version 5+). */
  habits: Habit[]
  habit_checks: HabitCheck[]
  journal: JournalEntry[]
  books: Book[]
  expenses: Expense[]
  countdowns: Countdown[]
  /** Highlights, drawings and notes in books' PDFs (version 6+). */
  book_marks: BookMark[]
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

export interface IcsImportResult {
  canceled: boolean
  added: number
  updated: number
  skipped: number
}

export interface EventRemoveResult {
  /** The event as it was before the change, for Undo. Null if nothing changed. */
  before: CalendarEvent | null
  events: CalendarEvent[]
}

export interface AppInfo {
  version: string
  dataPath: string
  platform: string
}

/** The mini apps, opened from the Apps tab. */
export type AppPage = 'habits' | 'journal' | 'reading' | 'expenses' | 'countdowns'
export const APP_PAGES: readonly AppPage[] = ['habits', 'journal', 'reading', 'expenses', 'countdowns']

/** The PDF reader is opened from the Reading list and belongs to the Apps tab. */
export type Page =
  'clock' | 'tasks' | 'calendar' | 'notes' | 'focus' | 'progress' | 'apps' | AppPage | 'reader' | 'settings'

/* ---------- IPC contract ---------- */

/** Request/response channels: renderer → main via ipcRenderer.invoke / ipcMain.handle. */
export interface IpcContract {
  'tasks:list': { args: []; result: Task[] }
  'tasks:create': { args: [TaskCreate]; result: Task }
  'tasks:update': { args: [number, TaskUpdate]; result: Task }
  /** Deletes a task and its subtasks; returns everything removed (for Undo). */
  'tasks:remove': { args: [number]; result: Task[] }
  'tasks:restore': { args: [Task[]]; result: Task[] }
  'tasks:clearCompleted': { args: []; result: Task[] }
  /** Undo of ticking a repeating task: puts it back as it was and forgets that completion. */
  'tasks:undoRepeat': { args: [Task[]]; result: Task[] }

  'events:list': { args: []; result: CalendarEvent[] }
  'events:create': { args: [EventCreate]; result: CalendarEvent }
  'events:update': { args: [number, EventUpdate]; result: CalendarEvent }
  'events:updateOccurrence': { args: [number, string, EditScope, EventUpdate]; result: CalendarEvent[] }
  'events:remove': { args: [number]; result: CalendarEvent | null }
  'events:removeOccurrence': { args: [number, string, EditScope]; result: EventRemoveResult }
  'events:restore': { args: [CalendarEvent[]]; result: CalendarEvent[] }
  'events:importIcs': { args: []; result: IcsImportResult }
  'events:exportIcs': { args: []; result: ExportResult }

  'subs:list': { args: []; result: Subscription[] }
  'subs:add': { args: [SubscriptionCreate]; result: Subscription }
  'subs:remove': { args: [number]; result: void }
  'subs:sync': { args: [number | null]; result: Subscription[] }

  'notes:list': { args: []; result: Note[] }
  'notes:create': { args: [NoteCreate]; result: Note }
  'notes:update': { args: [number, NoteUpdate]; result: Note }
  'notes:remove': { args: [number]; result: Note | null }
  'notes:restore': { args: [Note[]]; result: Note[] }

  'focus:list': { args: [string]; result: FocusSession[] }

  'habits:list': { args: []; result: Habit[] }
  'habits:create': { args: [string]; result: Habit }
  'habits:rename': { args: [number, string]; result: Habit }
  'habits:remove': { args: [number]; result: HabitBundle | null }
  'habits:restore': { args: [HabitBundle]; result: Habit }
  'habits:checks': { args: [string]; result: HabitCheck[] }
  'habits:set': { args: [number, string, boolean]; result: void }

  'journal:get': { args: [string]; result: JournalEntry | null }
  'journal:days': { args: []; result: JournalDay[] }
  'journal:save': { args: [string, JournalUpdate]; result: JournalEntry | null }

  'books:list': { args: []; result: Book[] }
  'books:create': { args: [BookCreate]; result: Book }
  'books:update': { args: [number, BookUpdate]; result: Book }
  'books:remove': { args: [number]; result: BookBundle | null }
  'books:restore': { args: [BookBundle[]]; result: Book[] }
  /** Opens a file dialog. With a book id, links the chosen PDF to that book; without, adds a new book. */
  'books:openPdf': { args: [number | null]; result: Book | null }
  'books:readPdf': { args: [number]; result: PdfReadResult }
  'books:unlinkPdf': { args: [number]; result: Book }
  'marks:list': { args: [number]; result: BookMark[] }
  'marks:create': { args: [BookMarkCreate]; result: BookMark }
  'marks:update': { args: [number, BookMarkUpdate]; result: BookMark }
  'marks:remove': { args: [number]; result: BookMark | null }
  'marks:restore': { args: [BookMark[]]; result: BookMark[] }

  'expenses:list': { args: []; result: Expense[] }
  'expenses:create': { args: [ExpenseCreate]; result: Expense }
  'expenses:remove': { args: [number]; result: Expense | null }
  'expenses:restore': { args: [Expense[]]; result: Expense[] }

  'countdowns:list': { args: []; result: Countdown[] }
  'countdowns:create': { args: [CountdownCreate]; result: Countdown }
  'countdowns:update': { args: [number, CountdownUpdate]; result: Countdown }
  'countdowns:remove': { args: [number]; result: Countdown | null }
  'countdowns:restore': { args: [Countdown[]]; result: Countdown[] }

  'sync:status': { args: []; result: SyncStatus }
  'sync:choose': { args: []; result: SyncStatus }
  'sync:now': { args: []; result: SyncStatus }
  'sync:stop': { args: []; result: SyncStatus }

  'quick:close': { args: []; result: void }

  'checkins:list': { args: [string]; result: EventCheckin[] }
  'checkins:set': { args: [number, string, CheckinStatus | null]; result: EventCheckin | null }
  'progress:get': { args: [string, string]; result: ProgressData }

  'settings:get': { args: []; result: Settings }
  'settings:set': { args: [Partial<Settings>]; result: Settings }

  'timer:get': { args: []; result: TimerState }
  'timer:toggle': { args: []; result: TimerState }
  'timer:reset': { args: []; result: TimerState }
  'timer:skip': { args: []; result: TimerState }
  'timer:setMode': { args: [FocusMode]; result: TimerState }
  'timer:setTask': { args: [number | null]; result: TimerState }

  'data:export': { args: []; result: ExportResult }
  'data:import': { args: []; result: ImportResult }
  'data:reset': { args: []; result: void }
  'data:openFolder': { args: []; result: void }

  'window:setFullScreen': { args: [boolean]; result: boolean }
  'window:isFullScreen': { args: []; result: boolean }

  'mini:toggle': { args: []; result: boolean }
  'mini:isOpen': { args: []; result: boolean }
  'mini:close': { args: []; result: void }

  'update:status': { args: []; result: UpdateStatus }
  'update:check': { args: []; result: UpdateStatus }
  'update:install': { args: []; result: void }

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
  'settings:changed': Settings
  'mini:open': boolean
  'update:status': UpdateStatus
  'sync:status': SyncStatus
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
    remove(id: number): Promise<Task[]>
    restore(tasks: Task[]): Promise<Task[]>
    clearCompleted(): Promise<Task[]>
    undoRepeat(before: Task[]): Promise<Task[]>
  }
  events: {
    list(): Promise<CalendarEvent[]>
    create(input: EventCreate): Promise<CalendarEvent>
    update(id: number, patch: EventUpdate): Promise<CalendarEvent>
    updateOccurrence(id: number, date: string, scope: EditScope, patch: EventUpdate): Promise<CalendarEvent[]>
    remove(id: number): Promise<CalendarEvent | null>
    removeOccurrence(id: number, date: string, scope: EditScope): Promise<EventRemoveResult>
    restore(events: CalendarEvent[]): Promise<CalendarEvent[]>
    importIcs(): Promise<IcsImportResult>
    exportIcs(): Promise<ExportResult>
  }
  subscriptions: {
    list(): Promise<Subscription[]>
    add(input: SubscriptionCreate): Promise<Subscription>
    remove(id: number): Promise<void>
    /** Syncs one calendar, or all of them when `id` is null. */
    sync(id: number | null): Promise<Subscription[]>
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
  habits: {
    list(): Promise<Habit[]>
    create(title: string): Promise<Habit>
    rename(id: number, title: string): Promise<Habit>
    remove(id: number): Promise<HabitBundle | null>
    restore(bundle: HabitBundle): Promise<Habit>
    /** Ticks on or after `sinceDate`. */
    checks(sinceDate: string): Promise<HabitCheck[]>
    set(id: number, date: string, done: boolean): Promise<void>
  }
  journal: {
    get(date: string): Promise<JournalEntry | null>
    days(): Promise<JournalDay[]>
    /** Saves the entry for a date; an empty entry is deleted (returns null). */
    save(date: string, patch: JournalUpdate): Promise<JournalEntry | null>
  }
  books: {
    list(): Promise<Book[]>
    create(input: BookCreate): Promise<Book>
    update(id: number, patch: BookUpdate): Promise<Book>
    remove(id: number): Promise<BookBundle | null>
    restore(list: BookBundle[]): Promise<Book[]>
    openPdf(bookId: number | null): Promise<Book | null>
    readPdf(bookId: number): Promise<PdfReadResult>
    unlinkPdf(bookId: number): Promise<Book>
  }
  marks: {
    list(bookId: number): Promise<BookMark[]>
    create(input: BookMarkCreate): Promise<BookMark>
    update(id: number, patch: BookMarkUpdate): Promise<BookMark>
    remove(id: number): Promise<BookMark | null>
    restore(list: BookMark[]): Promise<BookMark[]>
  }
  expenses: {
    list(): Promise<Expense[]>
    create(input: ExpenseCreate): Promise<Expense>
    remove(id: number): Promise<Expense | null>
    restore(list: Expense[]): Promise<Expense[]>
  }
  countdowns: {
    list(): Promise<Countdown[]>
    create(input: CountdownCreate): Promise<Countdown>
    update(id: number, patch: CountdownUpdate): Promise<Countdown>
    remove(id: number): Promise<Countdown | null>
    restore(list: Countdown[]): Promise<Countdown[]>
  }
  sync: {
    status(): Promise<SyncStatus>
    /** Asks for a folder and starts syncing to it. */
    choose(): Promise<SyncStatus>
    now(): Promise<SyncStatus>
    stop(): Promise<SyncStatus>
  }
  quick: {
    close(): Promise<void>
  }
  checkins: {
    /** Answers for occurrences on or after `sinceDate` (YYYY-MM-DD). */
    list(sinceDate: string): Promise<EventCheckin[]>
    /** Marks one occurrence done or not done; null clears the answer. */
    set(eventId: number, date: string, status: CheckinStatus | null): Promise<EventCheckin | null>
  }
  progress: {
    /** Everything Progress needs for the dates from..to (YYYY-MM-DD, inclusive). */
    get(from: string, to: string): Promise<ProgressData>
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
    /** The task the next focus session is spent on (null = none). */
    setTask(taskId: number | null): Promise<TimerState>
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
  mini: {
    toggle(): Promise<boolean>
    isOpen(): Promise<boolean>
    close(): Promise<void>
  }
  update: {
    status(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    install(): Promise<void>
  }
  app: {
    ready(): Promise<void>
    info(): Promise<AppInfo>
  }
  on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): Unsubscribe
}
