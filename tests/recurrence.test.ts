import { describe, expect, it } from 'vitest'
import {
  expandEvents,
  normalizeRRule,
  occurrenceDates,
  parseRRule,
  presetRules,
  ruleContinuingFrom,
  ruleEndingBefore,
  RRuleError,
  weekOfMonth
} from '@shared/recurrence'
import type { CalendarEvent } from '@shared/types'

const dates = (start: string, rrule: string, from: string, to: string, ex: string[] = []): string[] =>
  occurrenceDates(start, parseRRule(rrule), from, to, ex)

function ev(p: Partial<CalendarEvent> & { id: number; date: string }): CalendarEvent {
  return {
    time: null,
    end_time: null,
    title: `E${p.id}`,
    location: '',
    rrule: null,
    exdates: [],
    uid: null,
    subscription_id: null,
    created_at: '2026-01-01T00:00:00.000Z',
    ...p
  }
}

describe('parseRRule', () => {
  it('parses and normalises the parts we support', () => {
    expect(normalizeRRule('freq=weekly;byday=mo,we;interval=2')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE')
    expect(normalizeRRule('RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3')).toBe('FREQ=MONTHLY;BYDAY=-1FR;COUNT=3')
    expect(parseRRule('FREQ=DAILY;UNTIL=20261231T235959Z').until).toBe('2026-12-31')
  })

  it('rejects nonsense in strict mode and drops unknown parts in lenient mode', () => {
    expect(() => parseRRule('FREQ=HOURLY')).toThrow(RRuleError)
    expect(() => parseRRule('FREQ=DAILY;BYHOUR=9')).toThrow(RRuleError)
    expect(normalizeRRule('FREQ=DAILY;BYHOUR=9', false)).toBe('FREQ=DAILY')
    expect(() => parseRRule('FREQ=DAILY;INTERVAL=0')).toThrow(RRuleError)
  })
})

describe('occurrenceDates', () => {
  it('daily with interval and count', () => {
    expect(dates('2026-03-01', 'FREQ=DAILY;INTERVAL=2;COUNT=3', '2026-01-01', '2026-12-31')).toEqual([
      '2026-03-01',
      '2026-03-03',
      '2026-03-05'
    ])
  })

  it('weekly on several days, only inside the window', () => {
    // 2026-12-07 is a Monday.
    expect(dates('2026-12-07', 'FREQ=WEEKLY;BYDAY=MO,TH', '2026-12-08', '2026-12-21')).toEqual([
      '2026-12-10',
      '2026-12-14',
      '2026-12-17',
      '2026-12-21'
    ])
  })

  it('every weekday skips weekends', () => {
    expect(dates('2026-12-11', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', '2026-12-11', '2026-12-15')).toEqual([
      '2026-12-11',
      '2026-12-14',
      '2026-12-15'
    ])
  })

  it('monthly on the 2nd Tuesday and on the last Friday', () => {
    expect(dates('2026-01-13', 'FREQ=MONTHLY;BYDAY=2TU', '2026-01-01', '2026-03-31')).toEqual([
      '2026-01-13',
      '2026-02-10',
      '2026-03-10'
    ])
    expect(dates('2026-01-30', 'FREQ=MONTHLY;BYDAY=-1FR', '2026-01-01', '2026-03-31')).toEqual([
      '2026-01-30',
      '2026-02-27',
      '2026-03-27'
    ])
  })

  it('monthly on day 31 skips short months, like RFC 5545', () => {
    expect(dates('2026-01-31', 'FREQ=MONTHLY;BYMONTHDAY=31', '2026-01-01', '2026-05-31')).toEqual([
      '2026-01-31',
      '2026-03-31',
      '2026-05-31'
    ])
  })

  it('yearly on 29 February only in leap years', () => {
    expect(dates('2024-02-29', 'FREQ=YEARLY', '2024-01-01', '2032-12-31')).toEqual([
      '2024-02-29',
      '2028-02-29',
      '2032-02-29'
    ])
  })

  it('honours UNTIL and exdates; COUNT includes excluded dates', () => {
    expect(dates('2026-12-01', 'FREQ=DAILY;UNTIL=20261203', '2026-11-01', '2027-01-01')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03'
    ])
    expect(dates('2026-12-01', 'FREQ=DAILY;COUNT=3', '2026-11-01', '2027-01-01', ['2026-12-02'])).toEqual([
      '2026-12-01',
      '2026-12-03'
    ])
  })

  it('is fast far in the future without a count', () => {
    const t = performance.now()
    expect(dates('2000-01-01', 'FREQ=DAILY', '2100-01-01', '2100-01-03')).toHaveLength(3)
    expect(performance.now() - t).toBeLessThan(200)
  })
})

describe('presets', () => {
  it('offers the Google Calendar style options for a date', () => {
    // 2026-12-09 is the second Wednesday of December.
    expect(weekOfMonth('2026-12-09')).toEqual({ n: 2, isLast: false, weekday: 'WE' })
    expect(presetRules('2026-12-09').map((p) => p.rrule)).toEqual([
      'FREQ=DAILY',
      'FREQ=WEEKLY;BYDAY=WE',
      'FREQ=MONTHLY;BYDAY=2WE',
      'FREQ=MONTHLY;BYMONTHDAY=9',
      'FREQ=YEARLY',
      'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'
    ])
    // 2026-12-30 is the fifth and last Wednesday: only "last" is offered.
    const keys = presetRules('2026-12-30').map((p) => p.key)
    expect(keys).toContain('monthlyLast')
    expect(keys).not.toContain('monthlyNth')
  })
})

describe('splitting a series', () => {
  it('ends a series before a date and continues it with the remaining count', () => {
    expect(ruleEndingBefore('2026-12-01', 'FREQ=DAILY', '2026-12-05')).toBe('FREQ=DAILY;UNTIL=20261204')
    expect(ruleEndingBefore('2026-12-01', 'FREQ=DAILY;COUNT=10', '2026-12-05')).toBe('FREQ=DAILY;COUNT=4')
    expect(ruleEndingBefore('2026-12-01', 'FREQ=DAILY', '2026-12-01')).toBeNull()
    expect(ruleContinuingFrom('2026-12-01', 'FREQ=DAILY;COUNT=10', '2026-12-05')).toBe('FREQ=DAILY;COUNT=6')
  })
})

describe('expandEvents', () => {
  it('mixes single and repeating events, sorted with all-day first', () => {
    const list = [
      ev({ id: 1, date: '2026-12-09', time: '10:00' }),
      ev({ id: 2, date: '2026-12-01', rrule: 'FREQ=WEEKLY;BYDAY=WE' }),
      ev({ id: 3, date: '2026-12-02', time: '08:00', rrule: 'FREQ=DAILY', exdates: ['2026-12-09'] })
    ]
    const out = expandEvents(list, '2026-12-09', '2026-12-10')
    expect(out.map((o) => [o.event.id, o.date, o.recurring])).toEqual([
      [2, '2026-12-09', true],
      [1, '2026-12-09', false],
      [3, '2026-12-10', true]
    ])
  })

  it('treats a broken rule as a single event instead of crashing', () => {
    const out = expandEvents([ev({ id: 1, date: '2026-12-09', rrule: 'garbage' })], '2026-12-01', '2026-12-31')
    expect(out.map((o) => o.date)).toEqual(['2026-12-09'])
  })
})
