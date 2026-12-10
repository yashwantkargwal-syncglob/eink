import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runMigrations } from '../src/main/db/migrations'
import { createRepos, ReadOnlyEventError, type Repos } from '../src/main/db/repos'
import { calendarUrl, subscriptionCreate, backup } from '@shared/validate'

vi.mock('electron', () => ({ net: {}, app: { getLocale: () => 'en-US' } }))
const { CalendarSync } = await import('../src/main/subscriptions')

const URL_A = 'https://calendar.google.com/calendar/ical/me%40gmail.com/private-abc/basic.ics'

const ics = (...events: string[]): string => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n')
const vevent = (uid: string, date: string, title: string, extra = ''): string =>
  ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART;VALUE=DATE:${date}`, `SUMMARY:${title}`, extra, 'END:VEVENT']
    .filter(Boolean)
    .join('\r\n')

let db: Database.Database
let repos: Repos

beforeEach(() => {
  db = new Database(':memory:')
  runMigrations(db)
  repos = createRepos(db)
})

describe('calendar address validation', () => {
  it('accepts https and turns webcal into https', () => {
    expect(calendarUrl(URL_A)).toBe(URL_A)
    expect(calendarUrl('webcal://example.com/cal.ics')).toBe('https://example.com/cal.ics')
    expect(calendarUrl('  https://example.com/a.ics  ')).toBe('https://example.com/a.ics')
  })

  it('rejects anything that is not a plain https address', () => {
    for (const bad of [
      'http://example.com/a.ics',
      'file:///C:/a.ics',
      'calendar',
      '',
      'https://u:p@example.com/a.ics',
      42
    ]) {
      expect(() => calendarUrl(bad)).toThrow()
    }
  })

  it('uses the host as the default name', () => {
    expect(subscriptionCreate({ name: '  ', url: URL_A }).name).toBe('calendar.google.com')
    expect(() => subscriptionCreate({ name: 'x', url: URL_A, extra: 1 })).toThrow()
  })
})

describe('linked calendars repository', () => {
  const parsed = (uid: string | null, date: string, title: string) => ({
    uid,
    title,
    date,
    time: null,
    end_time: null,
    location: '',
    rrule: null,
    exdates: []
  })

  it('updates events in place by UID, adds new ones and removes deleted ones', () => {
    const sub = repos.subscriptions.add({ name: 'Work', url: URL_A })
    expect(
      repos.subscriptions.replaceEvents(sub.id, [parsed('a', '2026-12-10', 'A'), parsed('b', '2026-12-11', 'B')])
    ).toEqual({ added: 2, updated: 0, removed: 0 })
    const idA = repos.events.list().find((e) => e.uid === 'a')!.id

    const r = repos.subscriptions.replaceEvents(sub.id, [
      parsed('a', '2026-12-12', 'A moved'),
      parsed('c', '2026-12-13', 'C')
    ])
    expect(r).toEqual({ added: 1, updated: 1, removed: 1 })
    const list = repos.events.list()
    expect(list.map((e) => e.title).sort()).toEqual(['A moved', 'C'])
    expect(list.find((e) => e.uid === 'a')).toMatchObject({ id: idA, date: '2026-12-12', subscription_id: sub.id })
    expect(repos.subscriptions.get(sub.id)).toMatchObject({ event_count: 2, last_error: null })
    expect(repos.subscriptions.get(sub.id)!.last_sync).not.toBeNull()
  })

  it('keeps linked events read-only and separate from own events with the same UID', () => {
    const sub = repos.subscriptions.add({ name: 'Work', url: URL_A })
    repos.subscriptions.replaceEvents(sub.id, [parsed('same', '2026-12-10', 'Linked')])
    // The same Google event imported once from a file is a separate, editable copy.
    expect(repos.events.importMany([parsed('same', '2026-12-10', 'Imported')])).toEqual({ added: 1, updated: 0 })
    const linked = repos.events.list().find((e) => e.subscription_id === sub.id)!
    expect(() => repos.events.update(linked.id, { title: 'x' })).toThrow(ReadOnlyEventError)
    expect(() => repos.events.remove(linked.id)).toThrow(ReadOnlyEventError)
    expect(() => repos.events.removeOccurrence(linked.id, linked.date, 'this')).toThrow(ReadOnlyEventError)
    expect(() => repos.events.restore([{ ...linked, title: 'hijack' }])).toThrow(ReadOnlyEventError)
    expect(repos.events.ownList().map((e) => e.title)).toEqual(['Imported'])
  })

  it('removing a calendar removes its events; backups keep the address but not the events', () => {
    const sub = repos.subscriptions.add({ name: 'Work', url: URL_A })
    repos.subscriptions.replaceEvents(sub.id, [parsed('a', '2026-12-10', 'A')])
    repos.events.create({ date: '2026-12-10', title: 'Mine' })

    const b = repos.data.exportAll()
    expect(b.version).toBe(6)
    expect(b.events.map((e) => e.title)).toEqual(['Mine'])
    expect(b.subscriptions).toEqual([{ name: 'Work', url: URL_A }])

    repos.data.importAll(backup(JSON.parse(JSON.stringify(b))))
    expect(repos.subscriptions.list()).toEqual([expect.objectContaining({ name: 'Work', url: URL_A, event_count: 0 })])

    repos.subscriptions.remove(repos.subscriptions.list()[0].id)
    expect(repos.subscriptions.list()).toEqual([])
    expect(repos.events.list().map((e) => e.title)).toEqual(['Mine'])
  })
})

describe('CalendarSync', () => {
  it('links a calendar only if it downloads, and refuses duplicates', async () => {
    const fetchText = vi.fn(async () => ics(vevent('x', '20261210', 'Holiday')))
    const onChange = vi.fn()
    const sync = new CalendarSync(repos, fetchText, onChange)
    const sub = await sync.add({ name: 'Home', url: URL_A })
    expect(sub).toMatchObject({ name: 'Home', event_count: 1 })
    expect(onChange).toHaveBeenCalled()
    await expect(sync.add({ name: 'Again', url: URL_A })).rejects.toThrow(/already linked/)

    const broken = new CalendarSync(repos, async () => '<html>not a calendar</html>', onChange)
    await expect(broken.add({ name: 'Bad', url: 'https://example.com/a.ics' })).rejects.toThrow(/iCalendar/)
    const offline = new CalendarSync(
      repos,
      async () => {
        throw new Error('HTTP 404')
      },
      onChange
    )
    await expect(offline.add({ name: 'Bad', url: 'https://example.com/b.ics' })).rejects.toThrow(/HTTP 404/)
    expect(repos.subscriptions.list()).toHaveLength(1)
  })

  it('picks up changes on the next sync, and a failed sync keeps the old events', async () => {
    let file = ics(vevent('1', '20261210', 'One'), vevent('2', '20261211', 'Two'))
    let fail = false
    const sync = new CalendarSync(
      repos,
      async () => {
        if (fail) throw new Error('offline')
        return file
      },
      () => {}
    )
    const sub = await sync.add({ name: 'G', url: URL_A })

    file = ics(vevent('1', '20261210', 'One (renamed)'), vevent('3', '20261212', 'Three', 'RRULE:FREQ=WEEKLY'))
    await sync.syncAll()
    expect(
      repos.events
        .list()
        .map((e) => e.title)
        .sort()
    ).toEqual(['One (renamed)', 'Three'])
    expect(repos.events.list().find((e) => e.uid === '3')!.rrule).toBe('FREQ=WEEKLY')

    fail = true
    const after = await sync.syncOne(sub.id)
    expect(after!.last_error).toMatch(/offline/)
    expect(repos.events.list()).toHaveLength(2)

    fail = false
    expect((await sync.syncOne(sub.id))!.last_error).toBeNull()
  })

  it('runs one download at a time per calendar', async () => {
    let calls = 0
    const sync = new CalendarSync(
      repos,
      async () => {
        calls++
        return ics(vevent('1', '20261210', 'One'))
      },
      () => {}
    )
    const sub = await sync.add({ name: 'G', url: URL_A })
    calls = 0
    await Promise.all([sync.syncOne(sub.id), sync.syncOne(sub.id), sync.syncAll()])
    expect(calls).toBe(1)
  })
})
