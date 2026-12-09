import { describe, expect, it } from 'vitest'
import * as v from '@shared/validate'

describe('IPC validation', () => {
  it('accepts a valid task and trims the title', () => {
    expect(v.taskCreate({ title: '  Hello ', priority: 3, due_date: '2026-12-09' })).toEqual({
      title: 'Hello',
      priority: 3,
      due_date: '2026-12-09'
    })
  })

  it('rejects bad input', () => {
    expect(() => v.taskCreate({ title: '' })).toThrow(v.ValidationError)
    expect(() => v.taskCreate({ title: 'x', priority: 4 })).toThrow(v.ValidationError)
    expect(() => v.taskCreate({ title: 'x', due_date: '2026-02-30' })).toThrow(v.ValidationError)
    expect(() => v.taskCreate({ title: 'x', extra: 1 })).toThrow(/unknown field/)
    expect(() => v.taskCreate('x')).toThrow(v.ValidationError)
    expect(() => v.id(-1)).toThrow(v.ValidationError)
    expect(() => v.id(1.5)).toThrow(v.ValidationError)
    expect(() => v.eventCreate({ date: '2026-12-09', title: 'x', time: '25:00' })).toThrow(v.ValidationError)
  })

  it('validates settings against the allowed values', () => {
    expect(v.settingsPatch({ theme: 'night', focusMinutes: 50 })).toEqual({ theme: 'night', focusMinutes: 50 })
    expect(() => v.settingsPatch({ theme: 'blue' })).toThrow(/invalid value/)
    expect(() => v.settingsPatch({ focusMinutes: 30 })).toThrow(/invalid value/)
    expect(() => v.settingsPatch({ hacker: true })).toThrow(/unknown setting/)
  })
})
