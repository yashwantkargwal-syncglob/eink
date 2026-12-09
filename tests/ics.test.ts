import { describe, expect, it } from 'vitest'
import { parseIcs, serializeIcs } from '@shared/ics'
import type { CalendarEvent } from '@shared/types'

const wrap = (body: string): string =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', body.trim(), 'END:VCALENDAR'].join('\r\n')

describe('parseIcs', () => {
  it('reads all-day and timed events, location, escapes and folded lines', () => {
    const { events, skipped } = parseIcs(
      wrap(`
BEGIN:VEVENT
UID:a@test
DTSTART;VALUE=DATE:20261225
DTEND;VALUE=DATE:20261226
SUMMARY:Christmas\\, family
END:VEVENT
BEGIN:VEVENT
UID:b@test
DTSTART:20261209T093000
DTEND:20261209T103000
SUMMARY:Stand-up with a very long title that is folded
  over two lines
LOCATION:Room 4\\nFloor 2
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Reminder
END:VALARM
END:VEVENT`)
    )
    expect(skipped).toBe(0)
    expect(events[0]).toMatchObject({ uid: 'a@test', date: '2026-12-25', time: null, title: 'Christmas, family' })
    expect(events[1]).toMatchObject({
      uid: 'b@test',
      date: '2026-12-09',
      time: '09:30',
      end_time: '10:30',
      title: 'Stand-up with a very long title that is folded over two lines',
      location: 'Room 4\nFloor 2'
    })
  })

  it('converts UTC and TZID times to local time', () => {
    const { events } = parseIcs(
      wrap(`
BEGIN:VEVENT
UID:c
DTSTART;TZID=Asia/Kolkata:20261209T150000
SUMMARY:IST
END:VEVENT
BEGIN:VEVENT
UID:d
DTSTART:20261209T093000Z
SUMMARY:UTC
END:VEVENT`)
    )
    const expected = (utcMs: number): { date: string; time: string } => {
      const d = new Date(utcMs)
      const pad = (n: number): string => String(n).padStart(2, '0')
      return {
        date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        time: `${pad(d.getHours())}:${pad(d.getMinutes())}`
      }
    }
    expect(events[0]).toMatchObject(expected(Date.UTC(2026, 11, 9, 9, 30)))
    expect(events[1]).toMatchObject(expected(Date.UTC(2026, 11, 9, 9, 30)))
  })

  it('keeps RRULE and EXDATE, and turns a moved occurrence into its own event', () => {
    const { events } = parseIcs(
      wrap(`
BEGIN:VEVENT
UID:series
DTSTART;VALUE=DATE:20261207
RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20270201T000000Z
EXDATE;VALUE=DATE:20261214
SUMMARY:Weekly
END:VEVENT
BEGIN:VEVENT
UID:series
RECURRENCE-ID;VALUE=DATE:20261221
DTSTART;VALUE=DATE:20261222
SUMMARY:Weekly (moved)
END:VEVENT
BEGIN:VEVENT
UID:series
RECURRENCE-ID;VALUE=DATE:20261228
STATUS:CANCELLED
DTSTART;VALUE=DATE:20261228
SUMMARY:Weekly
END:VEVENT`)
    )
    expect(events).toHaveLength(2)
    expect(events[0].rrule).toBe('FREQ=WEEKLY;BYDAY=MO;UNTIL=20270201')
    expect(events[0].exdates).toEqual(['2026-12-14', '2026-12-21', '2026-12-28'])
    expect(events[1]).toMatchObject({ uid: 'series#2026-12-21', date: '2026-12-22', rrule: null })
  })

  it('skips broken and cancelled events, and rejects non-calendar files', () => {
    const { events, skipped } = parseIcs(
      wrap(`
BEGIN:VEVENT
UID:x
SUMMARY:No start
END:VEVENT
BEGIN:VEVENT
UID:y
DTSTART:20261209
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
DTSTART:20261209
RRULE:FREQ=SECONDLY
END:VEVENT`)
    )
    expect(skipped).toBe(2)
    expect(events).toEqual([expect.objectContaining({ title: '(No title)', rrule: null, uid: null })])
    expect(() => parseIcs('hello world')).toThrow(/iCalendar/)
  })
})

describe('serializeIcs', () => {
  const base: CalendarEvent = {
    id: 1,
    date: '2026-12-09',
    time: '09:00',
    end_time: null,
    title: 'Meeting, with; commas',
    location: '',
    rrule: 'FREQ=WEEKLY;BYDAY=WE;UNTIL=20270101',
    exdates: ['2026-12-16'],
    uid: null,
    subscription_id: null,
    created_at: '2026-12-01T00:00:00.000Z'
  }

  it('writes events that read back the same', () => {
    const allDay: CalendarEvent = { ...base, id: 2, time: null, rrule: null, exdates: [], title: 'Holiday' }
    const text = serializeIcs([base, allDay], new Date('2026-12-09T00:00:00Z'))
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(text).toContain('DTEND:20261209T100000')
    expect(text).toContain('RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20270101T235959')
    expect(text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)

    const back = parseIcs(text).events
    expect(back).toHaveLength(2)
    expect(back[0]).toMatchObject({
      date: '2026-12-09',
      time: '09:00',
      end_time: '10:00',
      title: base.title,
      rrule: 'FREQ=WEEKLY;BYDAY=WE;UNTIL=20270101',
      exdates: ['2026-12-16']
    })
    expect(back[1]).toMatchObject({ date: '2026-12-09', time: null, title: 'Holiday' })
  })
})
