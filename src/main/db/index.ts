import Database from 'better-sqlite3'
import { runMigrations } from './migrations'
import { createRepos, type Repos } from './repos'
import { seedSampleData } from './seed'

export interface OpenedDb {
  db: Database.Database
  repos: Repos
}

/** Opens (or creates) the database, enables WAL, runs migrations and seeds sample data on first run. */
export function openDatabase(file: string): OpenedDb {
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 3000')

  const before = (db.prepare("SELECT name FROM sqlite_master WHERE name = 'schema_version'").get() ?? null) as {
    name: string
  } | null
  runMigrations(db)
  const repos = createRepos(db)

  // First run = there was no schema before this launch.
  if (!before && repos.data.isEmpty()) seedSampleData(repos)

  return { db, repos }
}

export type { Repos }
