import { describe, expect, it } from 'vitest'
import en from '../src/shared/locales/en.json'
import hi from '../src/shared/locales/hi.json'
import ta from '../src/shared/locales/ta.json'
import { createFormatter, createTranslator, describeRule, resolveLocale } from '@shared/i18n'

const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('locale files', () => {
  const enKeys = Object.keys(en).sort()
  for (const [name, file] of [
    ['hi', hi],
    ['ta', ta]
  ] as const) {
    it(`${name}.json has exactly the same keys as en.json`, () => {
      expect(Object.keys(file).sort()).toEqual(enKeys)
    })

    it(`${name}.json uses the same {placeholders} and has no empty strings`, () => {
      const rec = file as Record<string, string>
      for (const key of enKeys) {
        const value = rec[key]
        expect(value.trim(), key).not.toBe('')
        expect(placeholders(value), key).toEqual(placeholders((en as Record<string, string>)[key]))
      }
    })
  }
})

describe('translator', () => {
  it('interpolates, falls back to English and to the key', () => {
    const t = createTranslator('hi')
    expect(t.t('tasks.summary', { left: 2, done: 3 })).toContain('2')
    expect(t.t('tasks.summary', { left: 2, done: 3 })).toContain('3')
    expect(createTranslator('en').t('due.overdue', { label: 'Today' })).toBe('Overdue · Today')
    // Unknown placeholders stay visible instead of silently disappearing.
    expect(createTranslator('en').t('due.overdue')).toBe('Overdue · {label}')
  })

  it('chooses plural forms', () => {
    const t = createTranslator('en')
    expect(t.tn('notes.words', 1)).toBe('1 word')
    expect(t.tn('notes.words', 0)).toBe('0 words')
    expect(t.tn('notes.words', 5)).toBe('5 words')
  })

  it('resolves the system language', () => {
    expect(resolveLocale('system', 'hi-IN')).toBe('hi')
    expect(resolveLocale('system', 'ta')).toBe('ta')
    expect(resolveLocale('system', 'de-DE')).toBe('en')
    expect(resolveLocale('ta', 'en-US')).toBe('ta')
  })
})

describe('formatter', () => {
  const en = createTranslator('en')
  const f = createFormatter(en)

  it('formats relative days', () => {
    expect(f.relativeDay('2026-12-09', '2026-12-09')).toBe('Today')
    expect(f.relativeDistance('2026-12-12', '2026-12-09')).toBe('In 3 days')
    expect(f.relativeDistance('2026-12-08', '2026-12-09')).toBe('Yesterday')
    expect(f.due('2026-12-01', false, '2026-12-09')?.overdue).toBe(true)
    expect(f.due('2026-12-01', true, '2026-12-09')?.overdue).toBe(false)
  })

  it('uses Intl month and weekday names in every language', () => {
    expect(f.monthName(11)).toBe('December')
    expect(createFormatter(createTranslator('hi')).monthName(11)).toBe('दिसंबर')
    expect(createFormatter(createTranslator('ta')).weekdayName('MO', 'long')).toBe('திங்கள்')
  })

  it('keeps latin digits and splits the day period for the big clock', () => {
    const d = new Date(2026, 11, 9, 14, 5)
    expect(f.time(d, false)).toBe('14:05')
    expect(createFormatter(createTranslator('hi')).time(d, false)).toBe('14:05')
    const parts = f.timeParts(d, true)
    expect(parts.main).toBe('2:05')
    expect(parts.period.toLowerCase()).toBe('pm')
  })
})

describe('describeRule', () => {
  const tr = createTranslator('en')
  const fmt = createFormatter(tr)
  const d = (rule: string | null, start = '2026-12-09'): string => describeRule(rule, start, tr, fmt)

  it('describes the preset rules like Google Calendar', () => {
    expect(d(null)).toBe('Does not repeat')
    expect(d('FREQ=DAILY')).toBe('Daily')
    expect(d('FREQ=WEEKLY;BYDAY=WE')).toBe('Weekly on Wednesday')
    expect(d('FREQ=MONTHLY;BYDAY=2WE')).toBe('Monthly on the second Wednesday')
    expect(d('FREQ=MONTHLY;BYDAY=-1WE')).toBe('Monthly on the last Wednesday')
    expect(d('FREQ=MONTHLY;BYMONTHDAY=9')).toBe('Monthly on day 9')
    expect(d('FREQ=YEARLY')).toBe('Annually on 9 December')
    expect(d('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')).toBe('Every weekday (Monday to Friday)')
  })

  it('describes custom rules with interval, count and end date', () => {
    expect(d('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH')).toBe('Every 2 weeks on Tue, Thu')
    expect(d('FREQ=DAILY;INTERVAL=3;COUNT=1')).toBe('Every 3 days, 1 time')
    expect(d('FREQ=DAILY;COUNT=5')).toBe('Daily, 5 times')
    expect(d('FREQ=DAILY;UNTIL=20270115')).toMatch(/^Daily, until Fri, 15 Jan,? 2027$/)
    expect(d('FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1')).toBe('Custom repeat')
  })

  it('works in Hindi and Tamil', () => {
    for (const loc of ['hi', 'ta'] as const) {
      const t2 = createTranslator(loc)
      const text = describeRule('FREQ=WEEKLY;BYDAY=WE;COUNT=3', '2026-12-09', t2, createFormatter(t2))
      expect(text).not.toMatch(/\{|\}/)
      expect(text).toContain('3')
    }
  })
})
