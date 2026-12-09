import { describe, expect, it } from 'vitest'
import {
  addDays,
  diffDays,
  dueInfo,
  formatCountdown,
  formatTime,
  isValidISODate,
  isValidTime,
  monthGrid,
  relativeDayLabel,
  relativeDistance,
  toISODate,
  weekdayHeaders
} from '@shared/date'

describe('ISO dates', () => {
  it('formats local dates as YYYY-MM-DD', () => {
    expect(toISODate(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(toISODate(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
  })

  it('validates dates including month lengths and leap years', () => {
    expect(isValidISODate('2026-02-28')).toBe(true)
    expect(isValidISODate('2026-02-29')).toBe(false)
    expect(isValidISODate('2028-02-29')).toBe(true)
    expect(isValidISODate('2026-13-01')).toBe(false)
    expect(isValidISODate('2026-1-01')).toBe(false)
    expect(isValidISODate(20260101)).toBe(false)
  })

  it('validates HH:MM times', () => {
    expect(isValidTime('00:00')).toBe(true)
    expect(isValidTime('23:59')).toBe(true)
    expect(isValidTime('24:00')).toBe(false)
    expect(isValidTime('9:30')).toBe(false)
  })

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('counts calendar days, ignoring DST', () => {
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2)
    expect(diffDays('2026-10-24', '2026-10-26')).toBe(2)
    expect(diffDays('2026-12-09', '2026-12-01')).toBe(-8)
  })
})

describe('relative labels', () => {
  const today = '2026-12-09'
  it('labels nearby days', () => {
    expect(relativeDayLabel('2026-12-09', today)).toBe('Today')
    expect(relativeDayLabel('2026-12-10', today)).toBe('Tomorrow')
    expect(relativeDayLabel('2026-12-08', today)).toBe('Yesterday')
    expect(relativeDayLabel('2026-12-12', today)).toBe('Sat 12 Dec')
    expect(relativeDayLabel('2027-01-04', today)).toBe('Mon 4 Jan 2027')
  })

  it('describes distance', () => {
    expect(relativeDistance('2026-12-14', today)).toBe('In 5 days')
    expect(relativeDistance('2026-12-06', today)).toBe('3 days ago')
    expect(relativeDistance(today, today)).toBe('Today')
  })

  it('marks overdue only for open tasks', () => {
    expect(dueInfo('2026-12-08', false, today)).toEqual({ label: 'Overdue · Yesterday', overdue: true })
    expect(dueInfo('2026-12-08', true, today)).toEqual({ label: 'Yesterday', overdue: false })
    expect(dueInfo(null, false, today)).toBeNull()
  })
})

describe('month grid', () => {
  it('has 42 days starting on Monday', () => {
    const g = monthGrid(2026, 11, 'mon') // December 2026 starts on a Tuesday
    expect(g).toHaveLength(42)
    expect(g[0]).toBe('2026-11-30')
    expect(g[1]).toBe('2026-12-01')
  })

  it('can start on Sunday', () => {
    const g = monthGrid(2026, 11, 'sun')
    expect(g[0]).toBe('2026-11-29')
    expect(weekdayHeaders('sun')[0]).toBe('Sun')
    expect(weekdayHeaders('mon')[6]).toBe('Sun')
  })

  it('starts on the 1st when the month begins on the week start', () => {
    expect(monthGrid(2026, 5, 'mon')[0]).toBe('2026-06-01') // 1 June 2026 is a Monday
  })
})

describe('time formatting', () => {
  it('supports 24h and 12h', () => {
    expect(formatTime('09:05', false)).toBe('09:05')
    expect(formatTime('00:15', true)).toBe('12:15 AM')
    expect(formatTime('12:00', true)).toBe('12:00 PM')
    expect(formatTime('23:45', true)).toBe('11:45 PM')
  })

  it('formats countdowns rounding up', () => {
    expect(formatCountdown(25 * 60_000)).toBe('25:00')
    expect(formatCountdown(400)).toBe('00:01')
    expect(formatCountdown(0)).toBe('00:00')
    expect(formatCountdown(-5)).toBe('00:00')
  })
})
