import { useState } from 'react'
import { addDays, diffDays, isValidISODate } from '@shared/date'
import type { Countdown } from '@shared/types'
import { AppFrame } from '../components/AppFrame'
import { EmptyState, SectionTitle } from '../components/Controls'
import { TrashIcon } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { countdowns as actions, useData } from '../store/data'

function AddCountdown({ today }: { today: string }): React.JSX.Element {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(() => addDays(today, 30))
  const [onClock, setOnClock] = useState(true)
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = title.trim()
    if (!text || !isValidISODate(date)) return
    if (await actions.create({ title: text, date, on_clock: onClock })) setTitle('')
  }
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="flex flex-wrap items-center gap-2"
      aria-label={t('countdowns.add')}
    >
      <input
        className="field min-w-48 flex-1 text-lg"
        placeholder={t('countdowns.placeholder')}
        aria-label={t('countdowns.titleLabel')}
        maxLength={500}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input
        type="date"
        className="field w-44 font-sans text-sm"
        aria-label={t('event.date')}
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-2 font-sans text-sm">
        <input type="checkbox" className="box" checked={onClock} onChange={(e) => setOnClock(e.target.checked)} />
        {t('countdowns.onClock')}
      </label>
      <button type="submit" className="btn btn-primary px-6" disabled={!title.trim()}>
        {t('common.add')}
      </button>
    </form>
  )
}

function Row({ c, today }: { c: Countdown; today: string }): React.JSX.Element {
  const { t, tn, fmt } = useI18n()
  const n = diffDays(today, c.date)
  const past = n < 0
  const label = n === 0 ? t('common.today') : n > 0 ? tn('countdowns.daysLeft', n) : tn('countdowns.daysAgo', -n)
  return (
    <li
      className={`flex min-h-20 items-center gap-5 border-b border-gray-1 py-2 ${past ? 'text-gray-3' : ''}`}
      data-testid="countdown-row"
    >
      <span className="tnum w-24 shrink-0 text-center font-sans text-4xl leading-none font-semibold" aria-hidden="true">
        {n === 0 ? '0' : Math.abs(n)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-lg font-semibold">{c.title}</span>
        <span className="font-sans text-sm text-gray-3">
          {label} · {fmt.longDate(c.date)}
        </span>
      </span>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 font-sans text-sm">
        <input
          type="checkbox"
          className="box"
          checked={c.on_clock}
          onChange={(e) => void actions.update(c.id, { on_clock: e.target.checked })}
        />
        {t('countdowns.onClock')}
      </label>
      <button
        type="button"
        className="icon-btn"
        aria-label={`${t('common.delete')}: ${c.title}`}
        title={t('common.delete')}
        onClick={() => void actions.remove(c)}
      >
        <TrashIcon size={18} />
      </button>
    </li>
  )
}

export function CountdownsPage(): React.JSX.Element {
  const { t } = useI18n()
  const today = useToday()
  const all = useData((s) => s.countdowns)
  const upcoming = all.filter((c) => c.date >= today)
  const past = all.filter((c) => c.date < today).reverse()
  return (
    <AppFrame testId="countdowns-page">
      <AddCountdown today={today} />
      {all.length === 0 ? (
        <EmptyState title={t('countdowns.emptyTitle')}>{t('countdowns.emptyHint')}</EmptyState>
      ) : (
        <>
          {upcoming.length > 0 && (
            <section>
              <SectionTitle>{t('countdowns.upcoming')}</SectionTitle>
              <ul>
                {upcoming.map((c) => (
                  <Row key={c.id} c={c} today={today} />
                ))}
              </ul>
            </section>
          )}
          {past.length > 0 && (
            <section>
              <SectionTitle>{t('countdowns.past')}</SectionTitle>
              <ul>
                {past.map((c) => (
                  <Row key={c.id} c={c} today={today} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </AppFrame>
  )
}
