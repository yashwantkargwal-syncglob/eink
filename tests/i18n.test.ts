import { describe, expect, it } from 'vitest'
import en from '../src/shared/locales/en.json'
import { createFormatter, createTranslator, describeRule, LOCALE_CODES, LOCALES, resolveLocale } from '@shared/i18n'

const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('locale files', () => {
  const enKeys = Object.keys(en).sort()
  for (const [name, file] of Object.entries(LOCALES).filter(([code]) => code !== 'en')) {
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
    expect(resolveLocale('system', 'bn-BD')).toBe('bn')
    expect(resolveLocale('system', 'ur-PK')).toBe('ur')
    expect(resolveLocale('system', 'pa-Guru-IN')).toBe('pa')
    expect(resolveLocale('system', 'as')).toBe('as')
    // Hinglish is only ever chosen by hand.
    expect(resolveLocale('system', 'hinglish')).toBe('en')
    expect(resolveLocale('hinglish', 'en-US')).toBe('hinglish')
  })

  it('has every language in the settings list, with its own name', () => {
    expect(LOCALE_CODES).toHaveLength(14)
    expect(new Set(LOCALE_CODES)).toEqual(new Set(Object.keys(LOCALES)))
  })

  it('writes each language in its own script', () => {
    const script: Record<string, RegExp> = {
      hi: /[\u0900-\u097F]/,
      mr: /[\u0900-\u097F]/,
      bn: /[\u0980-\u09FF]/,
      as: /[\u0980-\u09FF]/,
      te: /[\u0C00-\u0C7F]/,
      ta: /[\u0B80-\u0BFF]/,
      gu: /[\u0A80-\u0AFF]/,
      ur: /[\u0600-\u06FF]/,
      kn: /[\u0C80-\u0CFF]/,
      or: /[\u0B00-\u0B7F]/,
      ml: /[\u0D00-\u0D7F]/,
      pa: /[\u0A00-\u0A7F]/
    }
    for (const [code, re] of Object.entries(script)) {
      expect(createTranslator(code as never).t('page.tasks'), code).toMatch(re)
    }
    // Assamese uses its own letters ৰ and ৱ, never the Bengali র.
    const asText = Object.values(LOCALES.as).join(' ')
    expect(asText).toMatch(/ৰ/)
    expect(asText).not.toMatch(/র/)
    // Hinglish is Latin script only.
    expect(Object.values(LOCALES.hinglish).join(' ')).not.toMatch(/[\u0900-\u097F]/)
  })
})

describe('formatter for languages missing in Chromium', () => {
  it('formats Odia, Assamese and Punjabi from bundled names, the same everywhere', () => {
    const d = '2026-12-10'
    const or = createFormatter(createTranslator('or'))
    expect(or.longDate(d)).toBe('ଗୁରୁବାର, ଡିସେମ୍ବର 10, 2026')
    expect(or.shortDate(d, d)).toBe('ଗୁରୁ, ଡିସେମ୍ବର 10')
    expect(or.time('15:05', true)).toBe('3:05 PM')
    const as = createFormatter(createTranslator('as'))
    expect(as.longDate(d)).toBe('বৃহস্পতিবাৰ, 10 ডিচেম্বৰ, 2026')
    expect(as.shortDate(d, '2025-01-01')).toBe('বৃহ, 10 ডিচে 2026')
    expect(as.timeParts(new Date(2026, 0, 1, 9, 5), true)).toEqual({
      main: '9.05',
      period: 'পূৰ্বাহ্ন',
      periodFirst: true
    })
    expect(as.time('21:30', false)).toBe('21:30')
    const pa = createFormatter(createTranslator('pa'))
    expect(pa.longDate(d)).toBe('ਵੀਰਵਾਰ, 10 ਦਸੰਬਰ 2026')
    expect(pa.monthName(1)).toBe('ਫ਼ਰਵਰੀ')
    expect(pa.weekdayHeaders('mon')[0]).toBe('ਸੋਮ')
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
