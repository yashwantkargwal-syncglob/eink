/*
 * A small, dependency-free i18n layer.
 * Messages live in ./locales/<code>.json as flat "dotted.keys". Placeholders look like {name}.
 * Plurals use "<key>.one" / "<key>.other" and Intl.PluralRules. Dates and times use Intl,
 * so month and weekday names come from the runtime's ICU data, except for languages whose data is
 * missing in Chromium (Odia, Assamese, Punjabi): those use the names in ./locale-dates.
 */

import as from './locales/as.json'
import bn from './locales/bn.json'
import en from './locales/en.json'
import gu from './locales/gu.json'
import hi from './locales/hi.json'
import hinglish from './locales/hinglish.json'
import kn from './locales/kn.json'
import ml from './locales/ml.json'
import mr from './locales/mr.json'
import or from './locales/or.json'
import pa from './locales/pa.json'
import ta from './locales/ta.json'
import te from './locales/te.json'
import ur from './locales/ur.json'
import { diffDays, parseISODate, toISODate } from './date'
import { DATE_NAMES, type DateNames } from './locale-dates'
import { tryParseRRule, WEEKDAY_CODES, type Weekday } from './recurrence'
import type { Currency, LanguageSetting, Locale } from './types'

export type MessageKey = keyof typeof en
type PluralOf<K> = K extends `${infer B}.other` ? B : never
export type PluralKey = PluralOf<MessageKey>
export type Params = Record<string, string | number>

export const LOCALES: Record<Locale, Partial<Record<MessageKey, string>>> = {
  en,
  hi,
  hinglish,
  bn,
  mr,
  te,
  ta,
  gu,
  ur,
  kn,
  or,
  ml,
  pa,
  as
}
/** In the order shown in Settings. */
export const LOCALE_CODES: readonly Locale[] = [
  'en',
  'hi',
  'hinglish',
  'bn',
  'mr',
  'te',
  'ta',
  'gu',
  'ur',
  'kn',
  'or',
  'ml',
  'pa',
  'as'
]
/** BCP 47 tags for Intl; latin digits everywhere. Hinglish formats dates like Indian English. */
export const LOCALE_TAGS: Record<Locale, string> = {
  en: 'en-IN',
  hi: 'hi-IN-u-nu-latn',
  hinglish: 'en-IN',
  bn: 'bn-IN-u-nu-latn',
  mr: 'mr-IN-u-nu-latn',
  te: 'te-IN-u-nu-latn',
  ta: 'ta-IN-u-nu-latn',
  gu: 'gu-IN-u-nu-latn',
  ur: 'ur-IN-u-nu-latn',
  kn: 'kn-IN-u-nu-latn',
  or: 'or-IN-u-nu-latn',
  ml: 'ml-IN-u-nu-latn',
  pa: 'pa-IN-u-nu-latn',
  as: 'as-IN-u-nu-latn'
}
/** The value of <html lang>: Hinglish is Hindi written in Latin script. */
export const htmlLang = (locale: Locale): string => (locale === 'hinglish' ? 'hi-Latn' : locale)
/** Languages written right to left. */
export const RTL_LOCALES: ReadonlySet<Locale> = new Set<Locale>(['ur'])
/** Each language's name in its own script, shown the same in every UI language. */
export const LANGUAGE_NAMES: Record<Locale, string> = {
  en: 'English',
  hi: 'हिन्दी',
  hinglish: 'Hinglish',
  bn: 'বাংলা',
  mr: 'मराठी',
  te: 'తెలుగు',
  ta: 'தமிழ்',
  gu: 'ગુજરાતી',
  ur: 'اردو',
  kn: 'ಕನ್ನಡ',
  or: 'ଓଡ଼ିଆ',
  ml: 'മലയാളം',
  pa: 'ਪੰਜਾਬੀ',
  as: 'অসমীয়া'
}

/** Picks the UI language. "System" never picks Hinglish (no system reports it). */
export function resolveLocale(setting: LanguageSetting, systemLanguage: string): Locale {
  if (setting !== 'system') return setting
  const lang = systemLanguage.toLowerCase().split(/[-_]/)[0] ?? ''
  if (lang === 'pan') return 'pa'
  return (LOCALE_CODES as readonly string[]).includes(lang) && lang !== 'hinglish' ? (lang as Locale) : 'en'
}

function interpolate(template: string, params?: Params): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m))
}

export interface Translator {
  locale: Locale
  tag: string
  t(key: MessageKey, params?: Params): string
  /** Plural-aware: picks "<key>.one" or "<key>.other" for `count`, which is also passed as {count}. */
  tn(key: PluralKey, count: number, params?: Params): string
}

export function createTranslator(locale: Locale): Translator {
  const messages = LOCALES[locale]
  const tag = LOCALE_TAGS[locale]
  const rules = new Intl.PluralRules(tag)
  const lookup = (key: string): string | undefined =>
    (messages as Record<string, string | undefined>)[key] ?? (LOCALES.en as Record<string, string | undefined>)[key]
  const t = (key: MessageKey, params?: Params): string => interpolate(lookup(key) ?? key, params)
  const tn = (key: PluralKey, count: number, params?: Params): string => {
    const form = rules.select(count)
    const text = lookup(`${key}.${form}`) ?? lookup(`${key}.other`) ?? key
    return interpolate(text, { ...params, count })
  }
  return { locale, tag, t, tn }
}

/* ---------------- formatting ---------------- */

export interface Formatter {
  /** "Wed, 9 Dec" (adds the year if it is not this year). */
  shortDate(iso: string, today?: string): string
  /** "Wednesday, 9 December 2026" */
  longDate(iso: string): string
  /** "9 December" */
  dayMonth(iso: string): string
  /** "December" */
  monthName(month0: number): string
  /** "Wednesday" */
  weekdayLong(iso: string): string
  /** Weekday names for code SU..SA. */
  weekdayName(code: Weekday, width: 'long' | 'short'): string
  /** Short weekday headers for a month grid in display order. */
  weekdayHeaders(weekStart: 'mon' | 'sun'): string[]
  /** "14:05" / "2:05 pm" from HH:MM or a Date. */
  time(t: string | Date, hour12: boolean): string
  /** The clock digits and the day period ("pm", "பிற்பகல்") separately, for the big clock. */
  timeParts(d: Date, hour12: boolean): { main: string; period: string; periodFirst: boolean }
  /** Today / Tomorrow / Yesterday / short date */
  relativeDay(iso: string, today: string): string
  /** Today / Tomorrow / Yesterday / In N days / N days ago */
  relativeDistance(iso: string, today: string): string
  due(due: string | null, done: boolean, today: string): { label: string; overdue: boolean } | null
  edited(iso: string, now: Date): string
  /** An amount in minor units (paise, cents), e.g. "₹1,240.50". */
  money(minor: number, currency: Currency): string
  /** The currency symbol, e.g. "₹". */
  currencySymbol(currency: Currency): string
}

/** Every supported currency has two decimals. */
export const MINOR_PER_UNIT = 100

/** "1,240.5" → 124050 minor units; null if it is not a positive amount. */
export function parseAmount(input: string): number | null {
  const clean = input.replace(/[\s,_']/g, '').replace(/^[^\d.]+/, '')
  if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(clean)) return null
  const n = Math.round(Number(clean) * MINOR_PER_UNIT)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/** A Sunday, used to get weekday names from Intl. */
const SUNDAY = new Date(2024, 0, 7)

export function createFormatter(tr: Translator): Formatter {
  const { tag, t, tn } = tr
  const cache = new Map<string, Intl.DateTimeFormat>()
  const dtf = (opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
    const key = JSON.stringify(opts)
    let f = cache.get(key)
    if (!f) {
      f = new Intl.DateTimeFormat(tag, opts)
      cache.set(key, f)
    }
    return f
  }
  const nfCache = new Map<string, Intl.NumberFormat>()
  const nf = (currency: Currency, display: 'symbol' | 'narrowSymbol' = 'narrowSymbol'): Intl.NumberFormat => {
    const key = `${currency}|${display}`
    let f = nfCache.get(key)
    if (!f) {
      f = new Intl.NumberFormat(tag, { style: 'currency', currency, currencyDisplay: display })
      nfCache.set(key, f)
    }
    return f
  }
  const names = DATE_NAMES[tr.locale]
  const weekdayName = (code: Weekday, width: 'long' | 'short'): string => {
    if (names) return (width === 'long' ? names.weekdays : names.weekdaysShort)[WEEKDAY_CODES.indexOf(code)]!
    const d = new Date(SUNDAY)
    d.setDate(SUNDAY.getDate() + WEEKDAY_CODES.indexOf(code))
    return dtf({ weekday: width }).format(d)
  }

  const f: Formatter = {
    shortDate(iso, today) {
      const d = parseISODate(iso)
      const withYear = today !== undefined && today.slice(0, 4) !== iso.slice(0, 4)
      return dtf({ weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(
        d
      )
    },
    longDate(iso) {
      return dtf({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parseISODate(iso))
    },
    dayMonth(iso) {
      return dtf({ day: 'numeric', month: 'long' }).format(parseISODate(iso))
    },
    monthName(month0) {
      return dtf({ month: 'long' }).format(new Date(2024, month0, 1))
    },
    weekdayLong(iso) {
      return dtf({ weekday: 'long' }).format(parseISODate(iso))
    },
    weekdayName,
    weekdayHeaders(weekStart) {
      const codes: Weekday[] = weekStart === 'mon' ? ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] : [...WEEKDAY_CODES]
      return codes.map((c) => weekdayName(c, 'short'))
    },
    time(value, hour12) {
      let d: Date
      if (typeof value === 'string') {
        const [h, m] = value.split(':').map(Number)
        d = new Date(2024, 0, 1, h, m)
      } else d = value
      return dtf({ hour: hour12 ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23' }).format(
        d
      )
    },
    timeParts(d, hour12) {
      const parts = dtf({
        hour: hour12 ? 'numeric' : '2-digit',
        minute: '2-digit',
        hourCycle: hour12 ? 'h12' : 'h23'
      }).formatToParts(d)
      const idx = parts.findIndex((p) => p.type === 'dayPeriod')
      const period = idx >= 0 ? parts[idx].value : ''
      const firstNum = parts.findIndex((p) => p.type === 'hour')
      const main = parts
        .filter((p) => p.type !== 'dayPeriod')
        .map((p) => p.value)
        .join('')
        .trim()
      return { main, period, periodFirst: idx >= 0 && idx < firstNum }
    },
    relativeDay(iso, today) {
      const diff = diffDays(today, iso)
      if (diff === 0) return t('common.today')
      if (diff === 1) return t('common.tomorrow')
      if (diff === -1) return t('common.yesterday')
      return f.shortDate(iso, today)
    },
    relativeDistance(iso, today) {
      const diff = diffDays(today, iso)
      if (diff === 0) return t('common.today')
      if (diff === 1) return t('common.tomorrow')
      if (diff === -1) return t('common.yesterday')
      return diff > 0 ? tn('rel.inDays', diff) : tn('rel.daysAgo', -diff)
    },
    due(due, done, today) {
      if (!due) return null
      const label = f.relativeDay(due, today)
      const overdue = !done && diffDays(today, due) < 0
      return { label: overdue ? t('due.overdue', { label }) : label, overdue }
    },
    edited(iso, now) {
      const then = new Date(iso)
      const min = Math.floor((now.getTime() - then.getTime()) / 60_000)
      if (min < 1) return t('edited.justNow')
      if (min < 60) return t('edited.minAgo', { count: min })
      const hours = Math.floor(min / 60)
      if (hours < 24 && toISODate(then) === toISODate(now)) return t('edited.hoursAgo', { count: hours })
      return f.shortDate(toISODate(then), toISODate(now))
    },
    money(minor, currency) {
      return nf(currency).format(minor / MINOR_PER_UNIT)
    },
    currencySymbol(currency) {
      return (
        nf(currency)
          .formatToParts(0)
          .find((p) => p.type === 'currency')?.value ?? currency
      )
    }
  }
  if (names) Object.assign(f, namedDateMethods(names))
  return f
}

/** Date and time formatting from a DateNames table, for languages Chromium's ICU lacks. */
function namedDateMethods(
  n: DateNames
): Pick<Formatter, 'shortDate' | 'longDate' | 'dayMonth' | 'monthName' | 'weekdayLong' | 'time' | 'timeParts'> {
  const fill = (pattern: string, d: Date): string =>
    pattern.replace(/\{(wd|WD|mon|MON|d|y)\}/g, (_m, k: string) => {
      switch (k) {
        case 'wd':
          return n.weekdaysShort[d.getDay()]!
        case 'WD':
          return n.weekdays[d.getDay()]!
        case 'mon':
          return n.monthsShort[d.getMonth()]!
        case 'MON':
          return n.months[d.getMonth()]!
        case 'd':
          return String(d.getDate())
        default:
          return String(d.getFullYear())
      }
    })
  const toDate = (value: string | Date): Date => {
    if (typeof value !== 'string') return value
    const [h, m] = value.split(':').map(Number)
    return new Date(2024, 0, 1, h, m)
  }
  const pad = (x: number): string => String(x).padStart(2, '0')
  const parts = (d: Date, hour12: boolean): { main: string; period: string; periodFirst: boolean } => {
    if (!hour12) return { main: `${pad(d.getHours())}:${pad(d.getMinutes())}`, period: '', periodFirst: false }
    const h = d.getHours() % 12 || 12
    const sep = n.time12.includes('{h}.{mm}') ? '.' : ':'
    return {
      main: `${h}${sep}${pad(d.getMinutes())}`,
      period: d.getHours() < 12 ? n.am : n.pm,
      periodFirst: n.time12.indexOf('{p}') < n.time12.indexOf('{h}')
    }
  }
  return {
    shortDate(iso, today) {
      const withYear = today !== undefined && today.slice(0, 4) !== iso.slice(0, 4)
      return fill(withYear ? n.shortYear : n.short, parseISODate(iso))
    },
    longDate: (iso) => fill(n.long, parseISODate(iso)),
    dayMonth: (iso) => fill(n.dayMonth, parseISODate(iso)),
    monthName: (month0) => n.months[month0]!,
    weekdayLong: (iso) => n.weekdays[parseISODate(iso).getDay()]!,
    time(value, hour12) {
      const p = parts(toDate(value), hour12)
      if (!p.period) return p.main
      return p.periodFirst ? `${p.period} ${p.main}` : `${p.main} ${p.period}`
    },
    timeParts: (d, hour12) => parts(d, hour12)
  }
}

/* ---------------- describing repeat rules ---------------- */

const WEEK_ORDER: Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']

/** Human description of an RRULE in the current language, e.g. "Monthly on the second Tuesday, 10 times". */
export function describeRule(rrule: string | null, start: string, tr: Translator, fmt: Formatter): string {
  const { t, tn } = tr
  if (!rrule) return t('repeat.none')
  const r = tryParseRRule(rrule)
  if (!r || r.bySetPos?.length) return t('repeat.complex')

  const startCode = WEEKDAY_CODES[parseISODate(start).getDay()]
  const dayList = (codes: Weekday[]): string => {
    const sorted = [...new Set(codes)].sort((a, b) => WEEK_ORDER.indexOf(a) - WEEK_ORDER.indexOf(b))
    return sorted.map((c) => fmt.weekdayName(c, sorted.length === 1 ? 'long' : 'short')).join(', ')
  }
  const n = r.interval
  let base: string | null = null

  const isWeeklyLike = r.freq === 'WEEKLY' || (r.freq === 'DAILY' && !!r.byDay?.length && n === 1)
  if (r.freq === 'DAILY' && !r.byDay?.length && !r.byMonthDay?.length && !r.byMonth?.length) {
    base = n === 1 ? t('repeat.daily') : t('repeat.everyNDays', { count: n })
  } else if (isWeeklyLike && !r.byMonthDay?.length && !r.byMonth?.length && !r.byDay?.some((b) => b.n)) {
    const codes = r.byDay?.length ? r.byDay.map((b) => b.day) : [startCode]
    const set = new Set(codes)
    if (n === 1 && set.size === 5 && ['MO', 'TU', 'WE', 'TH', 'FR'].every((c) => set.has(c as Weekday))) {
      base = t('repeat.weekdays')
    } else {
      base =
        n === 1
          ? t('repeat.weeklyOn', { day: dayList(codes) })
          : t('repeat.everyNWeeksOn', { count: n, day: dayList(codes) })
    }
  } else if (r.freq === 'MONTHLY' && !r.byMonth?.length) {
    const bd = r.byDay
    if (bd?.length === 1 && bd[0].n !== undefined && !r.byMonthDay?.length) {
      const nth = t(bd[0].n === -1 ? 'nth.last' : (`nth.${bd[0].n}` as MessageKey))
      const day = fmt.weekdayName(bd[0].day, 'long')
      base = n === 1 ? t('repeat.monthlyNth', { nth, day }) : t('repeat.everyNMonthsNth', { count: n, nth, day })
    } else if (!bd?.length) {
      const days = r.byMonthDay ?? [Number(start.slice(8, 10))]
      if (days.length === 1 && days[0] > 0) {
        base = n === 1 ? t('repeat.monthlyDay', { n: days[0] }) : t('repeat.everyNMonthsDay', { count: n, n: days[0] })
      }
    } else if (n === 1 && bd.every((b) => b.n === undefined) && !r.byMonthDay?.length) {
      base = t('repeat.monthlyDays', { days: dayList(bd.map((b) => b.day)) })
    }
  } else if (r.freq === 'YEARLY' && !r.byDay?.length) {
    const month = r.byMonth?.length === 1 ? r.byMonth[0] : Number(start.slice(5, 7))
    const day = r.byMonthDay?.length === 1 ? r.byMonthDay[0] : Number(start.slice(8, 10))
    if ((r.byMonth?.length ?? 1) === 1 && (r.byMonthDay?.length ?? 1) === 1 && day > 0) {
      const date = fmt.dayMonth(`2024-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
      base = n === 1 ? t('repeat.yearly', { date }) : t('repeat.everyNYears', { count: n, date })
    }
  }

  if (!base) base = t('repeat.complex')
  if (r.count !== undefined) return tn('repeat.withCount', r.count, { rule: base })
  if (r.until) return t('repeat.withUntil', { rule: base, date: fmt.shortDate(r.until, '0000-01-01') })
  return base
}
