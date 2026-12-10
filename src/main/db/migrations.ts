import type Database from 'better-sqlite3'

export interface Migration {
  version: number
  name: string
  up: (db: Database.Database) => void
}

/** Append-only list. Never edit a migration that has shipped; add a new one instead. */
export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    up: (db) => {
      db.exec(`
        CREATE TABLE tasks (
          id INTEGER PRIMARY KEY,
          title TEXT NOT NULL,
          done INTEGER NOT NULL DEFAULT 0,
          priority INTEGER NOT NULL DEFAULT 2,
          due_date TEXT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX idx_tasks_due ON tasks(due_date);

        CREATE TABLE events (
          id INTEGER PRIMARY KEY,
          date TEXT NOT NULL,
          time TEXT NULL,
          title TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX idx_events_date ON events(date);

        CREATE TABLE notes (
          id INTEGER PRIMARY KEY,
          title TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );

        CREATE TABLE focus_sessions (
          id INTEGER PRIMARY KEY,
          mode TEXT NOT NULL,
          started_at TEXT NOT NULL,
          ended_at TEXT NOT NULL,
          completed INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX idx_focus_ended ON focus_sessions(ended_at);

        CREATE TABLE settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `)
    }
  },
  {
    version: 2,
    name: 'repeating events, end time, location, iCalendar UID',
    up: (db) => {
      db.exec(`
        ALTER TABLE events ADD COLUMN end_time TEXT NULL;
        ALTER TABLE events ADD COLUMN location TEXT NOT NULL DEFAULT '';
        ALTER TABLE events ADD COLUMN rrule TEXT NULL;
        ALTER TABLE events ADD COLUMN exdates TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE events ADD COLUMN uid TEXT NULL;
        CREATE UNIQUE INDEX idx_events_uid ON events(uid) WHERE uid IS NOT NULL;
      `)
    }
  },
  {
    version: 3,
    name: 'linked calendars (one-way iCal subscriptions)',
    up: (db) => {
      db.exec(`
        CREATE TABLE subscriptions (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          url TEXT NOT NULL UNIQUE,
          last_sync TEXT NULL,
          last_error TEXT NULL,
          created_at TEXT NOT NULL
        );
        ALTER TABLE events ADD COLUMN subscription_id INTEGER NULL;
        CREATE INDEX idx_events_subscription ON events(subscription_id);
        -- A UID is unique per source: the same Google event may exist once as an import and once linked.
        DROP INDEX idx_events_uid;
        CREATE UNIQUE INDEX idx_events_uid ON events(IFNULL(subscription_id, 0), uid) WHERE uid IS NOT NULL;
      `)
    }
  },
  {
    version: 4,
    name: 'progress: task completion log and event check-ins',
    up: (db) => {
      db.exec(`
        CREATE TABLE task_completions (
          id INTEGER PRIMARY KEY,
          task_id INTEGER NULL,
          title TEXT NOT NULL,
          done_at TEXT NOT NULL
        );
        CREATE INDEX idx_completions_task ON task_completions(task_id);
        CREATE INDEX idx_completions_done ON task_completions(done_at);
        -- Tasks that are already done count as done when they were last changed.
        INSERT INTO task_completions (task_id, title, done_at) SELECT id, title, updated_at FROM tasks WHERE done = 1;
        -- Deleting a task keeps its history. (INSERT OR REPLACE does not fire this: recursive_triggers is off.)
        CREATE TRIGGER trg_tasks_keep_history AFTER DELETE ON tasks BEGIN
          UPDATE task_completions SET task_id = NULL WHERE task_id = OLD.id;
        END;

        CREATE TABLE event_checkins (
          id INTEGER PRIMARY KEY,
          event_id INTEGER NULL,
          date TEXT NOT NULL,
          title TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('done', 'missed')),
          updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX idx_checkins_occurrence ON event_checkins(event_id, date) WHERE event_id IS NOT NULL;
        CREATE INDEX idx_checkins_date ON event_checkins(date);
        CREATE TRIGGER trg_events_keep_checkins AFTER DELETE ON events BEGIN
          UPDATE event_checkins SET event_id = NULL WHERE event_id = OLD.id;
        END;
      `)
    }
  }
]

/** Runs pending migrations inside a transaction each. Returns the resulting schema version. */
export function runMigrations(db: Database.Database, list: Migration[] = migrations): number {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)')
  const row = db.prepare('SELECT version FROM schema_version LIMIT 1').get() as { version: number } | undefined
  let current = row?.version ?? 0
  if (!row) db.prepare('INSERT INTO schema_version (version) VALUES (0)').run()

  const pending = [...list].sort((a, b) => a.version - b.version).filter((m) => m.version > current)
  for (const m of pending) {
    db.transaction(() => {
      m.up(db)
      db.prepare('UPDATE schema_version SET version = ?').run(m.version)
    })()
    current = m.version
  }
  return current
}
