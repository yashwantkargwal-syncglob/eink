# Paperboard

An e-ink style desktop dashboard for Windows, macOS and Linux. It looks and behaves like a sheet of
e-paper: grayscale only, square corners, no animations, and a short ink → paper flash when you
turn the page.

Five pages: **Clock**, **Tasks**, **Calendar**, **Notes** and **Focus** (Pomodoro), plus **Settings**.
Everything is stored locally in SQLite. Nothing is sent over the network, and the fonts are bundled,
so the app works fully offline.

Built with Electron (electron-vite), React, TypeScript, Tailwind CSS v4 and better-sqlite3.

Also included:

- **Repeating events, like Google Calendar.** Daily, weekly on a day, monthly on the 2nd Tuesday /
  last Friday / day 15, yearly, every weekday, or a custom rule (every N days/weeks/months/years,
  chosen weekdays, ends never / on a date / after N times). Editing or deleting one occurrence asks
  _This event / This and following events / All events_. Events also have an end time and a location.
- **Calendar files (.ics).** Import from Google Calendar, Outlook or Apple Calendar (recurring events,
  exceptions, time zones and cancelled occurrences are handled; importing the same file again updates
  instead of duplicating). Export all events as one .ics file.
- **Google Calendar, one way:** paste the calendar's secret iCal address and its events appear
  (read-only), refreshed every 30 minutes.
- **Event notifications:** a reminder before each event (off, at start, or 5/10/15/30 minutes
  before), and when an event ends a notification asks _"Was it completed?"_ with **Done / Not done**
  buttons. Past events can also be ticked off in the Calendar.
- **Progress page (`6`):** things done per week or month (tasks ticked off, events completed, focus
  sessions), compared with the period before, the event completion rate, focus time, a streak, a
  per-day bar chart, and a _"Did these happen?"_ list of past events that have no answer yet.
- **14 languages:** English, हिन्दी, Hinglish, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી, اردو (right to left),
  ಕನ್ನಡ, ଓଡ଼ିଆ, മലയാളം, ਪੰਜਾਬੀ and অসমীয়া, with a hand-written i18n layer (no library).
- **8 typefaces:** Serif (Literata), Sans (Inter), Mono (IBM Plex Mono), Handwriting (Kalam, also
  for Hindi/Marathi), Book (EB Garamond), Typewriter (Courier Prime), Easy to read (Atkinson
  Hyperlegible) and Rounded (Nunito). All bundled, so they work offline.
- **Mini clock:** a small always-on-top window with the time, the focus timer and the next event (`M`).
- **Auto-update** from GitHub Releases in the installed app, and GitHub Actions for CI and releases.

## Requirements

- Node.js 22 or newer (`node -v`)
- npm 10 or newer

You do **not** need Visual Studio, Xcode or Python. better-sqlite3 v13 ships prebuilt binaries
that work in both Node and Electron (see [Troubleshooting](#troubleshooting-better-sqlite3)).

## Setup

```bash
npm install
npm run dev
```

`npm run dev` starts the Vite dev server on **http://localhost:5176** and opens the Electron
window with hot reload. The port is fixed (`strictPort`), so if 5176 is busy the command stops
instead of picking another port.

## Scripts

| Command                                           | What it does                                                                                             |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                     | Run the app in development (Vite on port 5176).                                                          |
| `npm start`                                       | Run the production build without packaging.                                                              |
| `npm run build`                                   | Typecheck, build, and create an installer for the current OS in `release/<version>/`.                    |
| `npm run build:win` / `build:mac` / `build:linux` | Installer for one platform (NSIS / dmg / AppImage).                                                      |
| `npm run build:dir`                               | Unpacked app only (fast, good for checking a build).                                                     |
| `npm test`                                        | Unit tests (Vitest): date helpers, task sorting, validation, timer, DB repositories on in-memory SQLite. |
| `npm run test:e2e`                                | Builds, then runs the Playwright Electron smoke test.                                                    |
| `npm run lint` / `npm run format`                 | ESLint / Prettier.                                                                                       |
| `npm run typecheck`                               | TypeScript strict check of main, preload, renderer and tests.                                            |
| `npm run icons`                                   | Regenerates the grayscale app and tray icons.                                                            |

Build installers for a platform on that platform (dmg on macOS, AppImage on Linux). On Windows the
installer is `release/1.0.0/Paperboard-Setup-1.0.0.exe`.

## Where data is stored

The database is `paperboard.db` in Electron's `userData` folder:

| OS      | Path                                                     |
| ------- | -------------------------------------------------------- |
| Windows | `%APPDATA%\Paperboard\paperboard.db`                     |
| macOS   | `~/Library/Application Support/Paperboard/paperboard.db` |
| Linux   | `~/.config/Paperboard/paperboard.db`                     |

`npm run dev` uses a separate folder, `Paperboard Dev` (for example `%APPDATA%\Paperboard Dev`), so it can
run next to the installed app and test data never mixes with your real data. **Settings → Data → Open data folder**
opens it. You can also point the app at another folder with the `PAPERBOARD_USER_DATA` environment
variable (the tests do this so they never touch your real data).

The database uses WAL mode, so you will also see `paperboard.db-wal` and `paperboard.db-shm` next to
it. Back up with **Settings → Data → Export backup…** (a JSON file) rather than copying these files
while the app is running.

Schema changes go through the versioned migrations in `src/main/db/migrations.ts`
(`schema_version` table). Add a new entry to the array; never edit one that has shipped.

## Keyboard shortcuts

| Key            | Action                                         |
| -------------- | ---------------------------------------------- |
| `1` – `6`      | Clock, Tasks, Calendar, Notes, Focus, Progress |
| `,`            | Open settings                                  |
| `Esc`          | Close settings or a dialog                     |
| `N`            | New task (opens Tasks and focuses the input)   |
| `M`            | Open / close the mini clock                    |
| `Space`        | Start / pause the timer (on Focus)             |
| `Ctrl/Cmd + F` | Search tasks                                   |

Shortcuts are ignored while you type in a text field (except `Ctrl/Cmd + F`).

## Languages (i18n)

The app has its own small translation layer in [src/shared/i18n.ts](src/shared/i18n.ts), used by
both the main process (tray, menu, dialogs, notifications) and the UI.

- Messages live in flat JSON files in [src/shared/locales](src/shared/locales): `en.json`
  (the source), `hi.json`, `hinglish.json`, `bn.json`, `mr.json`, `te.json`, `ta.json`, `gu.json`,
  `ur.json`, `kn.json`, `or.json`, `ml.json`, `pa.json`, `as.json`. Keys are dotted
  (`tasks.clearCompleted`), placeholders look like `{count}`.
- Plurals use `key.one` / `key.other` and `Intl.PluralRules`. Month and weekday names, dates and
  times come from `Intl.DateTimeFormat`. Chromium has no date data for Odia and Assamese and broken
  data for Punjabi, so those three use names generated from CLDR in
  [locale-dates.ts](src/shared/locale-dates.ts). Digits are always 0–9.
- Settings → Language is a list: System (follows the computer), then every language in its own
  script. It switches instantly. Hinglish is never picked by "System".
- Urdu sets `dir="rtl"`: the layout uses logical CSS (`ms-`, `pe-`, `border-s`, `text-start`), so
  it mirrors; times and numbers stay left to right.
- Fonts: Noto Serif/Sans Devanagari and Tamil, Noto Sans Bengali (also Assamese), Telugu, Gujarati,
  Kannada, Oriya, Malayalam, Gurmukhi and Noto Naskh Arabic (Urdu), each only its own script subset.
- The translations other than English were written with AI assistance and checked by script for
  keys, placeholders and script, not by native speakers. Please report wording that sounds wrong.

Check a translation file: `node scripts/check-locale.mjs <code>` (same keys in the same order, same
`{placeholders}`, nothing empty). A unit test runs the same checks for every language.

**Adding a language:** copy `en.json` to `xx.json`, translate the values, then add `'xx'` to the
`Locale` type and `SETTING_VALUES.language` in `src/shared/types.ts`, and to `LOCALES`,
`LOCALE_CODES`, `LOCALE_TAGS` and `LANGUAGE_NAMES` in `src/shared/i18n.ts`.

## Event notifications and Progress

- **Reminders** (Settings → Notifications → Event reminders): one notification per occurrence,
  before it starts. All-day events are announced at 08:00.
- **"Was it completed?"** (Settings → Notifications → Ask if done): when an event ends (its end time,
  or one hour after the start, or 18:00 for all-day events), a notification asks with **Done** and
  **Not done** buttons. The answer is saved at once; clicking the notification opens Progress.
  Linux notifications have no buttons, so answer on the Progress page there.
- Notifications are only shown close to their time (a reminder up to 5 minutes late, a question up to
  2 hours after the end), at most 4 at once, so starting the app never floods you. Anything missed is
  listed on the Progress page under _"Did these happen?"_ (last 14 days). What was shown is
  remembered across restarts.
- **Progress** counts tasks ticked off (a log in `task_completions`, kept when a task is deleted or
  cleared), events answered _Done_ (`event_checkins`, also kept when the event is deleted) and
  completed focus sessions. Answers work for linked Google events too; they stay on this computer.
- Backups (version 4) include both tables. Older backups count each done task as done when it was
  last changed.

## Repeating events and .ics

Repeat rules are stored as standard iCalendar `RRULE` strings (for example
`FREQ=MONTHLY;BYDAY=2TU`) plus a list of removed dates, so they round-trip through .ics files.
Occurrences are computed on the fly for the visible month ([src/shared/recurrence.ts](src/shared/recurrence.ts)).
Supported: `FREQ` (daily, weekly, monthly, yearly), `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (with
1st–5th / last), `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`. Hourly/minutely rules from other calendars are
skipped and counted in the import summary.

Import: Calendar page (upload icon), Settings → Calendar files, or File → Import calendar. Export:
Settings → Calendar files.

## Linking Google Calendar (one-way)

Settings → Google Calendar. In Google Calendar on the web open Settings → your calendar →
_Integrate calendar_ and copy **Secret address in iCal format**, then paste it into Paperboard.
Any other calendar with an iCal/webcal address (Outlook, Apple iCloud public calendars, holidays)
works the same way.

- The main process downloads the file on start, every 30 minutes, after the computer wakes up and
  on _Sync now_ ([src/main/subscriptions.ts](src/main/subscriptions.ts)). Only `https://` (and
  `webcal://`) addresses are accepted.
- Events are matched by their iCalendar UID, so edits in Google update the same event here and
  deleted events disappear. A failed download keeps the last good copy and shows the error.
- Linked events are read-only in the app (main refuses to change them). Edit them in Google.
- The address is a secret: it is stored only in the local database, shown shortened in the UI, and
  is part of JSON backups (the events are not; they are downloaded again after an import).

Two-way sync would need the Google Calendar API with OAuth and is not included.

## Updates and releases

The installed app checks GitHub Releases for a newer version on start and every 6 hours (Settings →
Updates; it can be turned off). Development runs, tests and the unpacked build never update.

To publish a release: push the project to GitHub, then push a tag:

```bash
npm version minor        # bumps package.json and creates tag v1.1.0
git push --follow-tags
```

`.github/workflows/release.yml` builds the Windows, macOS and Linux installers and attaches them to
a GitHub Release, which installed copies then download. `.github/workflows/ci.yml` runs lint,
typecheck, unit tests and the Electron e2e test on every push and pull request.

macOS auto-update needs a signed app, so it is switched off there until you add signing.

## Installer size

|                               | Before | After  |
| ----------------------------- | ------ | ------ |
| Windows installer (NSIS, x64) | 130 MB | 108 MB |
| Installed size                | 378 MB | 293 MB |

What was removed, all in [electron-builder.yml](electron-builder.yml):

- **Chromium languages:** only the app's languages that Chromium has (`en-US`, `hi`, `ta`, `bn`, `gu`,
  `kn`, `ml`, `mr`, `te`, `ur`) are shipped (`electronLanguages`), not 55.
- **DirectX shader compiler** (`dxcompiler.dll`, `dxil.dll`, ~25 MB): only used by WebGPU, removed by
  [scripts/after-pack.cjs](scripts/after-pack.cjs).
- **Other platforms' SQLite binaries:** better-sqlite3 ships 8 prebuilt binaries; each installer keeps one.
- **Fonts:** only `.woff2` files and only the Latin subsets and each Indian script / Arabic subset.
- **Bundled code:** the renderer and main process are minified, and electron-updater is bundled into
  the main script instead of being shipped with its dependencies.
- `compression: maximum` for the installer.

Most of what is left (~85%) is Electron itself (Chromium + Node). Going much smaller means leaving
Electron, for example for Tauri, which uses the system web view and produces ~10 MB installers.

## Project layout

```
src/
  main/          Electron main process
    db/          better-sqlite3: open + WAL, migrations, repositories, first-run seed
    ipc.ts       ipcMain.handle for every channel; every input is validated here
    timer.ts     Focus timer (end-timestamp based, persisted, survives reloads)
    window.ts    Frameless window, title bar overlay, saved size/position
    tray.ts      Tray icon: Show window, Start/Pause focus, Mini clock, Quit
    menu.ts      Application menu (Edit roles make copy/paste work)
    mini.ts      Always-on-top mini clock window
    updater.ts   Auto-update through electron-updater
    i18n.ts      Language for tray, menus, dialogs and notifications
    reminders.ts Event reminders and "Was it completed?" notifications
  preload/       contextBridge: typed window.api (no Node in the renderer)
  renderer/      React UI
    pages/       Clock, Tasks, Calendar, Notes, Focus, Progress, Settings
    components/  Shell (title/status/tab bar, flash overlay, toast), controls, analog clock,
                 dialogs (event editor, custom repeat, "this / following / all")
    MiniApp.tsx  The mini clock window (same page, loaded with #mini)
    i18n.ts      useI18n() hook
    hooks/       Ticking time, shortcuts, theme
    store/       zustand stores and actions
    styles/      Tailwind v4 theme tokens and e-paper rules
  shared/        Types, IPC contract, date and task helpers, validation (used by all sides)
    locales/     en.json and 13 translations
    locale-dates.ts  Month/weekday names for Odia, Assamese, Punjabi (missing in Chromium)
    progress.ts  Progress numbers: periods, per-day counts, streak, unanswered events
    i18n.ts      Translator, plurals, Intl date formatting, repeat-rule descriptions
    recurrence.ts  RRULE parsing and expansion, Google-style presets, series splitting
    ics.ts       .ics import and export
tests/           Vitest unit tests
e2e/             Playwright Electron smoke test
```

Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. The renderer only
talks to `window.api`; main checks that IPC comes from the app's own page and validates every
argument. The packaged page has a strict Content-Security-Policy.

## The page-turn flash and "ghosting"

Switching pages runs an e-paper style refresh (`src/renderer/store/ui.ts`):

1. A full-screen overlay turns ink for 80 ms.
2. While the screen is fully covered, the old page is unmounted and the new page is mounted, and the
   overlay turns paper for 80 ms.
3. The overlay is removed.

Only one page component is ever mounted. The page container is keyed by the page, so it is recreated
(and scrolled to the top) on every switch. There is no afterimage layer, no keep-alive cache and no
opacity on page wrappers, so nothing of the previous page can show through.

**Settings → Page turn** switches between Full flash, Partial (one 70 ms light-gray overlay) and
Instant. Small in-page actions (ticking a task, opening a note) never flash; changing the month uses
the partial refresh at most.

### Manual QA for ghosting

The e2e test checks this automatically (`npm run test:e2e`). To check by hand:

1. `npm run dev`, then open DevTools (View → Toggle Developer Tools).
2. Press `1` `2` `3` `4` `5` `,` slowly, and look at the screen right after each flash: only the
   new page is visible, with no faint copy of the old one.
3. In the Console run `document.querySelectorAll('[data-page]').length` after each switch. It must
   always be `1`.

## Troubleshooting better-sqlite3

better-sqlite3 v13 is a Node-API module with prebuilt binaries for Windows, macOS and Linux
(x64 and arm64) inside the package (`node_modules/better-sqlite3/prebuilds`). Node-API binaries
are ABI-stable, so the same file works in Node (for the unit tests) and in Electron. That is why
there is no `postinstall` rebuild step and `npmRebuild` is off in `electron-builder.yml`.

If the app shows "could not open its database" or an error mentioning `NODE_MODULE_VERSION` or
`better_sqlite3.node`:

1. Reinstall cleanly: delete `node_modules` and `package-lock.json`, then `npm install`.
2. Check the prebuilt binary exists for your platform:
   `ls node_modules/better-sqlite3/prebuilds`.
3. If you are on an unusual platform without a prebuild, build from source for Electron:
   ```bash
   npm run rebuild          # electron-rebuild -f -w better-sqlite3
   ```
   Building from source needs a C++ toolchain:
   - **Windows:** Visual Studio Build Tools with the "Desktop development with C++" workload, and
     Python 3. If node-gyp says "Could not find any Visual Studio installation", open the
     Visual Studio Installer and finish or repair the Build Tools install.
   - **macOS:** `xcode-select --install`
   - **Linux:** `sudo apt install build-essential python3` (or your distro's equivalent).
4. If you build from source, set `npmRebuild: true` in `electron-builder.yml` so installers are
   built with the same binary.

## Known limitations

- Installers are not code-signed or notarized. Windows SmartScreen and macOS Gatekeeper will warn
  on first launch.
- Google Calendar sync is one-way (Google → Paperboard), with up to 30 minutes of delay; Google
  itself can take a few hours to update the secret iCal address after a change.
- Timed events are stored in local time without a time zone. Events imported from other zones are
  converted to your zone at import time.
- The quote of the day is in English in every language.
- Translations were not reviewed by native speakers (see Languages). Some grammar is kept neutral on
  purpose, e.g. Urdu ordinals use one gender ("پہلے") for every weekday.
- Event notifications need the app running (open or in the tray); they do not start the app.
- The date and time inputs use the system's native pickers, whose pop-ups follow the OS style.
- Closing the window quits the app on Windows and Linux, unless the focus timer is running or event
  notifications are switched on; then it keeps running in the tray (quit from the tray menu). On
  macOS the app stays in the dock, as usual.
