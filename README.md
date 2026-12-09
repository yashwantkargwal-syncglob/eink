# Paperboard

An e-ink style desktop dashboard for Windows, macOS and Linux. It looks and behaves like a sheet of
e-paper: grayscale only, square corners, no animations, and a short ink → paper flash when you
turn the page.

Five pages: **Clock**, **Tasks**, **Calendar**, **Notes** and **Focus** (Pomodoro), plus **Settings**.
Everything is stored locally in SQLite. Nothing is sent over the network, and the fonts are bundled,
so the app works fully offline.

Built with Electron (electron-vite), React, TypeScript, Tailwind CSS v4 and better-sqlite3.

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

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app in development (Vite on port 5176). |
| `npm start` | Run the production build without packaging. |
| `npm run build` | Typecheck, build, and create an installer for the current OS in `release/<version>/`. |
| `npm run build:win` / `build:mac` / `build:linux` | Installer for one platform (NSIS / dmg / AppImage). |
| `npm run build:dir` | Unpacked app only (fast, good for checking a build). |
| `npm test` | Unit tests (Vitest): date helpers, task sorting, validation, timer, DB repositories on in-memory SQLite. |
| `npm run test:e2e` | Builds, then runs the Playwright Electron smoke test. |
| `npm run lint` / `npm run format` | ESLint / Prettier. |
| `npm run typecheck` | TypeScript strict check of main, preload, renderer and tests. |
| `npm run icons` | Regenerates the grayscale app and tray icons. |

Build installers for a platform on that platform (dmg on macOS, AppImage on Linux). On Windows the
installer is `release/1.0.0/Paperboard-Setup-1.0.0.exe`.

## Where data is stored

The database is `paperboard.db` in Electron's `userData` folder:

| OS | Path |
| --- | --- |
| Windows | `%APPDATA%\Paperboard\paperboard.db` |
| macOS | `~/Library/Application Support/Paperboard/paperboard.db` |
| Linux | `~/.config/Paperboard/paperboard.db` |

In development the folder name comes from `productName` as well. **Settings → Data → Open data folder**
opens it. You can also point the app at another folder with the `PAPERBOARD_USER_DATA` environment
variable (the tests do this so they never touch your real data).

The database uses WAL mode, so you will also see `paperboard.db-wal` and `paperboard.db-shm` next to
it. Back up with **Settings → Data → Export backup…** (a JSON file) rather than copying these files
while the app is running.

Schema changes go through the versioned migrations in `src/main/db/migrations.ts`
(`schema_version` table). Add a new entry to the array; never edit one that has shipped.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `1` – `5` | Clock, Tasks, Calendar, Notes, Focus |
| `,` | Open settings |
| `Esc` | Close settings |
| `N` | New task (opens Tasks and focuses the input) |
| `Space` | Start / pause the timer (on Focus) |
| `Ctrl/Cmd + F` | Search tasks |

Shortcuts are ignored while you type in a text field (except `Ctrl/Cmd + F`).

## Project layout

```
src/
  main/          Electron main process
    db/          better-sqlite3: open + WAL, migrations, repositories, first-run seed
    ipc.ts       ipcMain.handle for every channel; every input is validated here
    timer.ts     Focus timer (end-timestamp based, persisted, survives reloads)
    window.ts    Frameless window, title bar overlay, saved size/position
    tray.ts      Tray icon: Show window, Start/Pause focus, Quit
    menu.ts      Application menu (Edit roles make copy/paste work)
  preload/       contextBridge: typed window.api (no Node in the renderer)
  renderer/      React UI
    pages/       Clock, Tasks, Calendar, Notes, Focus, Settings
    components/  Shell (title/status/tab bar, flash overlay, toast), controls, analog clock
    hooks/       Ticking time, shortcuts, theme
    store/       zustand stores and actions
    styles/      Tailwind v4 theme tokens and e-paper rules
  shared/        Types, IPC contract, date and task helpers, validation (used by all sides)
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
- Events are single, one-off entries (no recurring events, no end time).
- The date and time inputs use the system's native pickers, whose pop-ups follow the OS style.
- Closing the window quits the app on Windows and Linux, unless the focus timer is running; then it
  keeps running in the tray. On macOS the app stays in the dock, as usual.
