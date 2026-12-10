import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { migrations, runMigrations } from '../src/main/db/migrations'
import { createRepos, type Repos } from '../src/main/db/repos'
import { dueReminders } from '../src/main/reminders'
import { createTranslator } from '@shared/i18n'
import {
  occurrenceEnd,
  percentChange,
  periodRange,
  shiftPeriod,
  streak,
  summarize,
  totalOfFirstDays,
  unanswered
} from '@shared/progress'
import type { CalendarEvent, ProgressData } from '@shared/types'
import { backup } from '@shared/validate'

const ev = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: 1,
  date: '2026-12-10',
  time: '14:00',
  end_time: '15:00',
  title: 'Standup',
  location: '',
  rrule: null,
  exdates: [],
  uid: null,
  subscription_id: null,
  created_at: '2026-12-01T00:00:00.000Z',
  ...over
})

/** A local time as an ISO timestamp, so tests pass in every time zone. */
const local = (date: string, hhmm: string): string => {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = hhmm.split(':').map(Number)
  return new Date(y!, m! - 1, d!, h!, min!).toISOString()
}

describe('periods', () => {
  it('finds weeks for either week start and whole months', () => {
    // 2026-12-10 is a Thursday.
    expect(periodRange('week', '2026-12-10', 'mon')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(periodRange('week', '2026-12-10', 'sun')).toEqual({ from: '2026-12-06', to: '2026-12-12' })
    expect(periodRange('month', '2026-02-14', 'mon')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })

  it('steps back and forward', () => {
    expect(shiftPeriod('week', '2026-12-07', -1, 'mon')).toEqual({ from: '2026-11-30', to: '2026-12-06' })
    expect(shiftPeriod('month', '2026-12-01', 1, 'mon')).toEqual({ from: '2027-01-01', to: '2027-01-31' })
    expect(shiftPeriod('month', '2026-03-01', -1, 'mon')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })
})

describe('summarize', () => {
  const data: ProgressData = {
    completions: [
      { task_id: 1, title: 'a', done_at: local('2026-12-07', '09:00') },
      { task_id: null, title: 'b', done_at: local('2026-12-08', '23:30') },
      { task_id: 2, title: 'outside', done_at: local('2026-12-20', '10:00') }
    ],
    checkins: [
      { event_id: 1, date: '2026-12-08', title: 'x', status: 'done', updated_at: '' },
      { event_id: 2, date: '2026-12-09', title: 'y', status: 'missed', updated_at: '' },
      { event_id: null, date: '2026-12-09', title: 'z', status: 'done', updated_at: '' }
    ],
    focus: [
      {
        id: 1,
        mode: 'focus',
        started_at: local('2026-12-09', '10:00'),
        ended_at: local('2026-12-09', '10:25'),
        completed: true,
        task_id: null,
        task_title: null
      },
      // a long pause: counts at most 60 minutes
      {
        id: 2,
        mode: 'focus',
        started_at: local('2026-12-09', '11:00'),
        ended_at: local('2026-12-09', '14:00'),
        completed: true,
        task_id: null,
        task_title: null
      },
      {
        id: 3,
        mode: 'short',
        started_at: local('2026-12-09', '10:25'),
        ended_at: local('2026-12-09', '10:30'),
        completed: true,
        task_id: null,
        task_title: null
      },
      {
        id: 4,
        mode: 'focus',
        started_at: local('2026-12-09', '15:00'),
        ended_at: local('2026-12-09', '15:05'),
        completed: false,
        task_id: null,
        task_title: null
      }
    ],
    habits: []
  }

  it('counts per local day and in total', () => {
    const s = summarize(data, '2026-12-07', '2026-12-13', '2026-12-10')
    expect(s.days).toHaveLength(7)
    expect(s.days.map((d) => d.total)).toEqual([1, 2, 3, 0, 0, 0, 0])
    expect(s).toMatchObject({
      tasksDone: 2,
      eventsDone: 2,
      eventsMissed: 1,
      focusSessions: 2,
      focusMinutes: 85,
      total: 6,
      activeDays: 3,
      elapsedDays: 4
    })
    expect(s.rate).toBeCloseTo(2 / 3)
  })

  it('has no rate without answers', () => {
    expect(
      summarize({ completions: [], checkins: [], focus: [], habits: [] }, '2026-12-07', '2026-12-13', '2026-12-10').rate
    ).toBeNull()
  })

  it('compares like with like', () => {
    const s = summarize(data, '2026-12-07', '2026-12-13', '2026-12-10')
    expect(totalOfFirstDays(s, 2)).toBe(3)
    expect(percentChange(6, 4)).toBe(50)
    expect(percentChange(2, 4)).toBe(-50)
    expect(percentChange(3, 0)).toBeNull()
  })
})

describe('streak', () => {
  const day = (date: string): ProgressData['completions'][number] => ({
    task_id: null,
    title: '',
    done_at: local(date, '12:00')
  })

  it('counts consecutive days up to today, or up to yesterday while today is still empty', () => {
    const data: ProgressData = {
      completions: [day('2026-12-07'), day('2026-12-08'), day('2026-12-09')],
      checkins: [{ event_id: 1, date: '2026-12-05', title: '', status: 'done', updated_at: '' }],
      focus: [],
      habits: []
    }
    expect(streak(data, '2026-12-10')).toBe(3)
    expect(streak({ ...data, completions: [...data.completions, day('2026-12-10')] }, '2026-12-10')).toBe(4)
    expect(streak(data, '2026-12-11')).toBe(0)
  })

  it('does not count missed events', () => {
    const data: ProgressData = {
      completions: [],
      checkins: [{ event_id: 1, date: '2026-12-10', title: '', status: 'missed', updated_at: '' }],
      focus: [],
      habits: []
    }
    expect(streak(data, '2026-12-10')).toBe(0)
  })
})

describe('unanswered occurrences', () => {
  it('lists ended occurrences without an answer, newest first', () => {
    const daily = ev({ id: 1, date: '2026-12-08', rrule: 'FREQ=DAILY' })
    const allDay = ev({ id: 2, date: '2026-12-09', time: null, end_time: null, title: 'Holiday' })
    const now = new Date(2026, 11, 10, 14, 30) // today's standup has not ended yet
    const list = unanswered(
      [daily, allDay],
      [{ event_id: 1, date: '2026-12-08', title: '', status: 'done', updated_at: '' }],
      now,
      14
    )
    expect(list.map((x) => `${x.event.id}:${x.date}`)).toEqual(['2:2026-12-09', '1:2026-12-09'])
  })

  it('ends an event without an end time after an hour, and all-day events at 18:00', () => {
    expect(occurrenceEnd(ev({ end_time: null }), '2026-12-10')).toEqual(new Date(2026, 11, 10, 15, 0))
    expect(occurrenceEnd(ev({ time: null, end_time: null }), '2026-12-10')).toEqual(new Date(2026, 11, 10, 18, 0))
  })
})

describe('event notifications', () => {
  const tr = createTranslator('en')
  const base = {
    settings: { eventReminder: 10 as const, eventCheckin: true, hour12: false },
    sent: new Set<string>(),
    answered: () => false,
    tr
  }

  it('reminds before the start, with the minutes left', () => {
    const notes = dueReminders({ ...base, now: new Date(2026, 11, 10, 13, 52), events: [ev({})] })
    expect(notes).toEqual([
      expect.objectContaining({
        kind: 'start',
        key: 'start:1:2026-12-10',
        title: 'Standup',
        body: 'In 8 minutes · 14:00'
      })
    ])
    expect(dueReminders({ ...base, now: new Date(2026, 11, 10, 13, 49), events: [ev({})] })).toEqual([])
    // Shown once.
    expect(
      dueReminders({
        ...base,
        sent: new Set(['start:1:2026-12-10']),
        now: new Date(2026, 11, 10, 13, 55),
        events: [ev({})]
      })
    ).toEqual([])
  })

  it('says "starting now" at the start and stays quiet when reminders are off', () => {
    const at = new Date(2026, 11, 10, 14, 2)
    expect(dueReminders({ ...base, now: at, events: [ev({})] })[0]?.body).toBe('Starting now · 14:00')
    expect(
      dueReminders({ ...base, settings: { ...base.settings, eventReminder: 'off' }, now: at, events: [ev({})] })
    ).toEqual([])
  })

  it('asks whether it was completed after the end, unless it was answered', () => {
    const at = new Date(2026, 11, 10, 15, 10)
    const [note] = dueReminders({ ...base, now: at, events: [ev({})] })
    expect(note).toMatchObject({
      kind: 'checkin',
      eventId: 1,
      date: '2026-12-10',
      title: 'Was “Standup” completed?',
      body: 'Today · 14:00–15:00 · Answer here or on the Progress page.'
    })
    expect(dueReminders({ ...base, answered: () => true, now: at, events: [ev({})] })).toEqual([])
    // Too late: it waits on the Progress page instead.
    expect(dueReminders({ ...base, now: new Date(2026, 11, 10, 17, 30), events: [ev({})] })).toEqual([])
    expect(
      dueReminders({ ...base, settings: { ...base.settings, eventCheckin: false }, now: at, events: [ev({})] })
    ).toEqual([])
  })

  it('announces all-day events in the morning and asks about them in the evening', () => {
    const allDay = ev({ time: null, end_time: null, title: 'Holiday' })
    expect(dueReminders({ ...base, now: new Date(2026, 11, 10, 8, 30), events: [allDay] })[0]).toMatchObject({
      kind: 'start',
      body: 'Today · all day'
    })
    expect(dueReminders({ ...base, now: new Date(2026, 11, 10, 18, 5), events: [allDay] })[0]).toMatchObject({
      kind: 'checkin'
    })
  })
})

describe('progress in the database', () => {
  let db: Database.Database
  let repos: Repos
  let clock = new Date('2026-12-10T10:00:00.000Z')

  beforeEach(() => {
    db = new Database(':memory:')
    runMigrations(db)
    clock = new Date('2026-12-10T10:00:00.000Z')
    repos = createRepos(db, () => clock)
  })

  it('logs ticked tasks and keeps the log when tasks are deleted or cleared', () => {
    const a = repos.tasks.create({ title: 'A' })
    const b = repos.tasks.create({ title: 'B' })
    repos.tasks.update(a.id, { done: true })
    repos.tasks.update(b.id, { done: true })
    repos.tasks.update(b.id, { done: false }) // unticking removes it again
    let p = repos.progress.get('2026-12-10', '2026-12-10')
    expect(p.completions).toEqual([{ task_id: a.id, title: 'A', done_at: clock.toISOString() }])

    repos.tasks.clearCompleted()
    p = repos.progress.get('2026-12-10', '2026-12-10')
    expect(p.completions).toEqual([{ task_id: null, title: 'A', done_at: clock.toISOString() }])
  })

  it('re-links the log on Undo instead of counting a task twice', () => {
    const a = repos.tasks.update(repos.tasks.create({ title: 'A' }).id, { done: true })
    const removed = repos.tasks.remove(a.id)
    repos.tasks.restore(removed)
    expect(repos.progress.get('2026-12-10', '2026-12-10').completions).toEqual([
      { task_id: a.id, title: 'A', done_at: clock.toISOString() }
    ])
    // Editing a done task (INSERT OR REPLACE) must not detach its history.
    repos.tasks.update(a.id, { title: 'A2' })
    expect(repos.progress.get('2026-12-10', '2026-12-10').completions[0]?.task_id).toBe(a.id)
  })

  it('stores one answer per occurrence, also for linked events, and keeps it when the event goes', () => {
    const e = repos.events.create({ date: '2026-12-08', time: '09:00', title: 'Gym', rrule: 'FREQ=DAILY' })
    expect(repos.checkins.set(e.id, '2026-12-09', 'done')).toMatchObject({
      event_id: e.id,
      status: 'done',
      title: 'Gym'
    })
    expect(repos.checkins.set(e.id, '2026-12-09', 'missed')?.status).toBe('missed')
    expect(repos.checkins.list('2026-12-01')).toHaveLength(1)
    expect(() => repos.checkins.set(e.id, '2026-12-01', 'done')).toThrow(/no occurrence/)
    expect(repos.checkins.set(e.id, '2026-12-09', null)).toBeNull()
    expect(repos.checkins.list('2026-12-01')).toHaveLength(0)

    repos.checkins.set(e.id, '2026-12-09', 'done')
    repos.events.remove(e.id)
    expect(repos.checkins.list('2026-12-01')).toEqual([expect.objectContaining({ event_id: null, status: 'done' })])
  })

  it('moves an answer with an occurrence that is edited on its own or split off', () => {
    const e = repos.events.create({ date: '2026-12-01', time: '09:00', title: 'Run', rrule: 'FREQ=DAILY' })
    repos.checkins.set(e.id, '2026-12-03', 'done')
    repos.checkins.set(e.id, '2026-12-05', 'done')
    repos.events.updateOccurrence(e.id, '2026-12-03', 'this', { title: 'Long run' })
    const single = repos.events.list().find((x) => x.title === 'Long run')!
    expect(repos.checkins.get(single.id, '2026-12-03')?.status).toBe('done')

    repos.events.updateOccurrence(e.id, '2026-12-05', 'following', { time: '07:00' })
    const series = repos.events.list().find((x) => x.date === '2026-12-05')!
    expect(repos.checkins.get(series.id, '2026-12-05')?.status).toBe('done')
    expect(repos.checkins.get(e.id, '2026-12-05')).toBeNull()
  })

  it('backs up and restores the history; old backups rebuild it from done tasks', () => {
    const t = repos.tasks.update(repos.tasks.create({ title: 'A' }).id, { done: true })
    const e = repos.events.create({ date: '2026-12-09', title: 'Talk' })
    repos.checkins.set(e.id, '2026-12-09', 'done')
    const b = backup(JSON.parse(JSON.stringify(repos.data.exportAll())))
    expect(b.version).toBe(6)
    repos.data.clear()
    expect(repos.progress.get('2026-12-01', '2026-12-31').completions).toEqual([])
    repos.data.importAll(b)
    const p = repos.progress.get('2026-12-01', '2026-12-31')
    expect(p.completions).toHaveLength(1)
    expect(p.checkins).toEqual([expect.objectContaining({ event_id: e.id, status: 'done' })])

    const old = backup({
      ...JSON.parse(JSON.stringify(repos.data.exportAll())),
      version: 3,
      task_completions: undefined,
      event_checkins: undefined
    })
    expect(old.task_completions).toEqual([{ task_id: t.id, title: 'A', done_at: t.updated_at }])
    expect(old.event_checkins).toEqual([])
  })

  it('migration 4 counts tasks that were already done', () => {
    const fresh = new Database(':memory:')
    runMigrations(
      fresh,
      migrations.filter((m) => m.version <= 3)
    )
    fresh
      .prepare(
        "INSERT INTO tasks (title, done, priority, created_at, updated_at) VALUES ('Old', 1, 2, 'x', '2026-11-01T10:00:00.000Z')"
      )
      .run()
    runMigrations(fresh)
    expect(fresh.prepare('SELECT task_id, title, done_at FROM task_completions').all()).toEqual([
      { task_id: 1, title: 'Old', done_at: '2026-11-01T10:00:00.000Z' }
    ])
  })
})
