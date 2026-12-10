import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays, isValidISODate, parseISODate } from '@shared/date'
import type { JournalDay, JournalEntry, Mood } from '@shared/types'
import { AppFrame } from '../components/AppFrame'
import { ChevronLeft, ChevronRight } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { api, call } from '../lib/api'
import { beginSave, endSave, useUi } from '../store/ui'

const AUTOSAVE_MS = 350
const MOODS: readonly Mood[] = [1, 2, 3, 4, 5]
/** Days shown in the strip of recent days. */
const STRIP_DAYS = 14

/** The entry of one day. Keyed by date, so changing the day remounts it with fresh state. */
function DayEditor({
  date,
  entry,
  onSaved
}: {
  date: string
  entry: JournalEntry | null
  onSaved: (e: JournalEntry | null) => void
}): React.JSX.Element {
  const { t } = useI18n()
  const [mood, setMood] = useState<Mood | null>(entry?.mood ?? null)
  const [body, setBody] = useState(entry?.body ?? '')
  const pending = useRef<{ mood?: Mood | null; body?: string }>({})
  const timer = useRef<number | null>(null)
  const saving = useRef(false)

  const flush = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    pending.current = {}
    if (saving.current) endSave()
    saving.current = false
    if (patch.mood === undefined && patch.body === undefined) return
    void call(() => api.journal.save(date, patch), { save: true }).then((e) => {
      if (e !== undefined) onSaved(e)
    })
  }, [date, onSaved])

  const schedule = (patch: { mood?: Mood | null; body?: string }, now = false): void => {
    pending.current = { ...pending.current, ...patch }
    if (!saving.current) {
      saving.current = true
      beginSave()
    }
    if (timer.current !== null) window.clearTimeout(timer.current)
    if (now) flush()
    else timer.current = window.setTimeout(flush, AUTOSAVE_MS)
  }

  useEffect(() => flush, [flush])

  return (
    <section className="flex flex-col gap-5" aria-label={t('journal.entryLabel')}>
      <div className="flex flex-col gap-2">
        <span className="label-caps" id="mood-label">
          {t('journal.moodQuestion')}
        </span>
        <div role="group" aria-labelledby="mood-label" className="flex w-fit">
          {MOODS.map((m, idx) => (
            <button
              key={m}
              type="button"
              aria-pressed={mood === m}
              className={`btn btn-sm min-w-24 flex-col gap-0 py-1 ${idx > 0 ? '-ms-[2px]' : ''}`}
              onClick={() => {
                const next = mood === m ? null : m
                setMood(next)
                schedule({ mood: next }, true)
              }}
            >
              <span className="tnum text-base leading-tight font-bold">{m}</span>
              <span className="text-xs leading-tight">{t(`mood.${m}`)}</span>
            </button>
          ))}
        </div>
      </div>
      <textarea
        className="ruled min-h-[18rem] w-full resize-y bg-transparent text-[1.0625rem] select-text"
        placeholder={t('journal.placeholder')}
        aria-label={t('journal.bodyLabel')}
        spellCheck
        value={body}
        onChange={(e) => {
          setBody(e.target.value)
          schedule({ body: e.target.value })
        }}
      />
    </section>
  )
}

export function JournalPage(): React.JSX.Element {
  const { t, tn, fmt } = useI18n()
  const today = useToday()
  const requested = useUi((s) => s.journalDate)
  const [date, setDate] = useState(() => requested ?? today)
  const [entry, setEntry] = useState<JournalEntry | null | undefined>(undefined)
  const [days, setDays] = useState<JournalDay[]>([])

  // "Open journal" from the Calendar: use that day once.
  useEffect(() => {
    if (requested) useUi.setState({ journalDate: null })
  }, [requested])

  useEffect(() => {
    let live = true
    setEntry(undefined)
    void call(() => api.journal.get(date)).then((e) => {
      if (live) setEntry(e ?? null)
    })
    return () => {
      live = false
    }
  }, [date])

  const loadDays = useCallback(() => {
    void call(() => api.journal.days()).then((d) => d && setDays(d))
  }, [])
  useEffect(loadDays, [loadDays])

  const onSaved = useCallback(
    (e: JournalEntry | null) => {
      setDays((prev) => {
        const others = prev.filter((d) => d.date !== date)
        return e ? [...others, { date, mood: e.mood }].sort((a, b) => (a.date < b.date ? -1 : 1)) : others
      })
    },
    [date]
  )

  const byDate = new Map(days.map((d) => [d.date, d]))
  const strip = Array.from({ length: STRIP_DAYS }, (_, k) => addDays(today, k - STRIP_DAYS + 1))
  const written = days.length

  return (
    <AppFrame testId="journal-page">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="icon-btn"
          aria-label={t('journal.prevDay')}
          title={t('journal.prevDay')}
          onClick={() => setDate(addDays(date, -1))}
        >
          <ChevronLeft size={20} className="rtl:-scale-x-100" />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('journal.nextDay')}
          title={t('journal.nextDay')}
          onClick={() => setDate(addDays(date, 1))}
          disabled={date >= today}
        >
          <ChevronRight size={20} className="rtl:-scale-x-100" />
        </button>
        <div className="me-auto">
          <p className="label-caps">{fmt.relativeDistance(date, today)}</p>
          <h2 className="text-2xl leading-tight font-semibold" data-testid="journal-date">
            {fmt.longDate(date)}
          </h2>
        </div>
        <input
          type="date"
          className="field w-44 font-sans text-sm"
          aria-label={t('journal.pickDay')}
          value={date}
          max={today}
          onChange={(e) => isValidISODate(e.target.value) && setDate(e.target.value)}
        />
        {date !== today && (
          <button type="button" className="btn btn-sm" onClick={() => setDate(today)}>
            {t('common.today')}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex gap-1" role="group" aria-label={t('journal.recent')}>
          {strip.map((d) => {
            const e = byDate.get(d)
            const day = parseISODate(d).getDate()
            const active = d === date
            return (
              <button
                key={d}
                type="button"
                aria-pressed={active}
                aria-label={`${fmt.longDate(d)}: ${e ? (e.mood ? t('journal.withMood', { mood: t(`mood.${e.mood}`) }) : t('journal.written')) : t('journal.notWritten')}`}
                onClick={() => setDate(d)}
                className={`flex h-12 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center border-2 font-sans text-xs ${
                  active
                    ? 'border-ink bg-ink text-paper'
                    : e
                      ? 'border-ink hover:bg-gray-1'
                      : 'border-gray-1 text-gray-2 hover:bg-gray-1'
                }`}
              >
                <span className="tnum">{day}</span>
                <span className="tnum font-bold" aria-hidden="true">
                  {e ? (e.mood ?? '•') : ''}
                </span>
              </button>
            )
          })}
        </div>
        <p className="font-sans text-xs text-gray-3">{tn('journal.stripHint', written)}</p>
      </div>

      {entry !== undefined && <DayEditor key={date} date={date} entry={entry} onSaved={onSaved} />}
    </AppFrame>
  )
}
