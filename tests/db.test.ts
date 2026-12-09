import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { migrations, runMigrations } from '../src/main/db/migrations'
import { createRepos, type Repos } from '../src/main/db/repos'
import { seedSampleData } from '../src/main/db/seed'
import { DEFAULT_SETTINGS } from '@shared/types'
import { backup, ValidationError } from '@shared/validate'

let db: Database.Database
let repos: Repos

beforeEach(() => {
  db = new Database(':memory:')
  runMigrations(db)
  repos = createRepos(db)
})

describe('migrations', () => {
  it('records the latest schema version and is idempotent', () => {
    const latest = Math.max(...migrations.map((m) => m.version))
    expect(db.prepare('SELECT version FROM schema_version').get()).toEqual({ version: latest })
    expect(runMigrations(db)).toBe(latest)
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_version').get()).toEqual({ n: 1 })
  })

  it('applies new migrations on top of an existing database', () => {
    const extra = [
      ...migrations,
      { version: 99, name: 'test', up: (d: Database.Database) => d.exec('CREATE TABLE t99 (x)') }
    ]
    expect(runMigrations(db, extra)).toBe(99)
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 't99'").get()).toBeTruthy()
  })
})

describe('tasks repository', () => {
  it('creates with defaults and lists', () => {
    const t = repos.tasks.create({ title: 'Write tests' })
    expect(t).toMatchObject({ title: 'Write tests', done: false, priority: 2, due_date: null })
    expect(repos.tasks.list()).toHaveLength(1)
  })

  it('updates fields and bumps updated_at', () => {
    let tick = 0
    const r = createRepos(db, () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)))
    const t = r.tasks.create({ title: 'a', priority: 1 })
    const u = r.tasks.update(t.id, { done: true, priority: 3, due_date: '2026-12-24', title: 'b' })
    expect(u).toMatchObject({ done: true, priority: 3, due_date: '2026-12-24', title: 'b' })
    expect(u.updated_at > t.updated_at).toBe(true)
    expect(r.tasks.get(t.id)).toEqual(u)
  })

  it('throws when updating a missing task', () => {
    expect(() => repos.tasks.update(123, { done: true })).toThrow(/not found/)
  })

  it('removes and restores with the same id', () => {
    const t = repos.tasks.create({ title: 'Undo me', priority: 3 })
    const removed = repos.tasks.remove(t.id)
    expect(removed).toEqual(t)
    expect(repos.tasks.list()).toHaveLength(0)
    repos.tasks.restore([t])
    expect(repos.tasks.get(t.id)).toEqual(t)
  })

  it('clears completed tasks and returns them', () => {
    const a = repos.tasks.create({ title: 'a' })
    const b = repos.tasks.create({ title: 'b' })
    repos.tasks.update(a.id, { done: true })
    const cleared = repos.tasks.clearCompleted()
    expect(cleared.map((t) => t.id)).toEqual([a.id])
    expect(repos.tasks.list().map((t) => t.id)).toEqual([b.id])
  })
})

describe('events repository', () => {
  it('lists events by date with all-day first', () => {
    repos.events.create({ date: '2026-12-09', time: '14:00', title: 'later' })
    repos.events.create({ date: '2026-12-09', time: null, title: 'all day' })
    repos.events.create({ date: '2026-12-09', time: '09:00', title: 'early' })
    repos.events.create({ date: '2026-12-08', time: '23:00', title: 'yesterday' })
    expect(repos.events.list().map((e) => e.title)).toEqual(['yesterday', 'all day', 'early', 'later'])
  })

  it('removes and restores', () => {
    const e = repos.events.create({ date: '2026-12-09', title: 'x' })
    repos.events.remove(e.id)
    expect(repos.events.list()).toHaveLength(0)
    repos.events.restore([e])
    expect(repos.events.get(e.id)).toEqual(e)
  })
})

describe('notes repository', () => {
  it('sorts by last edited', () => {
    let tick = 0
    const r = createRepos(db, () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)))
    const a = r.notes.create({ title: 'A' })
    r.notes.create({ title: 'B' })
    r.notes.update(a.id, { body: 'edited' })
    expect(r.notes.list().map((n) => n.title)).toEqual(['A', 'B'])
  })
})

describe('focus sessions', () => {
  it('lists sessions since a timestamp', () => {
    repos.focus.add({
      mode: 'focus',
      started_at: '2026-12-08T09:00:00.000Z',
      ended_at: '2026-12-08T09:25:00.000Z',
      completed: true
    })
    repos.focus.add({
      mode: 'focus',
      started_at: '2026-12-09T09:00:00.000Z',
      ended_at: '2026-12-09T09:25:00.000Z',
      completed: true
    })
    const list = repos.focus.list('2026-12-09T00:00:00.000Z')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ mode: 'focus', completed: true })
  })
})

describe('settings repository', () => {
  it('returns defaults, persists changes and ignores corrupt values', () => {
    expect(repos.settings.getAll()).toEqual(DEFAULT_SETTINGS)
    const s = repos.settings.set({ theme: 'night', focusMinutes: 50 })
    expect(s.theme).toBe('night')
    expect(createRepos(db).settings.getAll().focusMinutes).toBe(50)
    db.prepare("UPDATE settings SET value = '\"purple\"' WHERE key = 'theme'").run()
    expect(repos.settings.getAll().theme).toBe(DEFAULT_SETTINGS.theme)
  })

  it('stores internal keys separately from settings', () => {
    repos.settings.setRaw('__window', { width: 1000 })
    expect(repos.settings.getRaw('__window')).toEqual({ width: 1000 })
    expect(Object.keys(repos.settings.getAll())).not.toContain('__window')
  })
})

describe('export / import / reset', () => {
  it('round-trips a backup', () => {
    seedSampleData(repos, '2026-12-09')
    repos.settings.set({ clockFace: 'roman' })
    const dump = repos.data.exportAll()
    expect(dump.tasks.length).toBeGreaterThan(0)

    const other = new Database(':memory:')
    runMigrations(other)
    const r2 = createRepos(other)
    const counts = r2.data.importAll(backup(JSON.parse(JSON.stringify(dump))))
    expect(counts.tasks).toBe(dump.tasks.length)
    expect(r2.tasks.list()).toEqual(dump.tasks)
    expect(r2.events.list()).toEqual(dump.events)
    expect(r2.notes.list()).toEqual(dump.notes)
    expect(r2.settings.getAll().clockFace).toBe('roman')
  })

  it('rejects files that are not backups', () => {
    expect(() => backup({ hello: 'world' })).toThrow(ValidationError)
    expect(() => backup({ app: 'paperboard', version: 1, tasks: [{ id: 'x' }], events: [], notes: [] })).toThrow(
      ValidationError
    )
  })

  it('reset clears data but keeps window state', () => {
    seedSampleData(repos, '2026-12-09')
    repos.settings.setRaw('__window', { width: 1000 })
    repos.settings.set({ theme: 'night' })
    repos.data.clear(false)
    expect(repos.data.isEmpty()).toBe(true)
    expect(repos.settings.getAll().theme).toBe(DEFAULT_SETTINGS.theme)
    expect(repos.settings.getRaw('__window')).toEqual({ width: 1000 })
  })
})

describe('seed', () => {
  it('creates sample tasks, events and a welcome note', () => {
    seedSampleData(repos, '2026-12-09')
    expect(repos.tasks.list().length).toBeGreaterThanOrEqual(5)
    expect(repos.events.list().length).toBeGreaterThanOrEqual(3)
    expect(repos.notes.list()[0].title).toMatch(/Welcome/)
  })
})
