import { useId, useMemo, useState } from 'react'
import {
  formatRRule,
  presetRules,
  tryParseRRule,
  WEEKDAY_CODES,
  weekOfMonth,
  type ByDay,
  type Freq,
  type PresetKey,
  type Rule,
  type Weekday
} from '@shared/recurrence'
import { isValidISODate, parseISODate } from '@shared/date'
import type { CalendarEvent, EditScope, EventUpdate, Occurrence, WeekStart } from '@shared/types'
import { useI18n, type I18n } from '../i18n'
import { events as eventActions, useData } from '../store/data'
import { Field, Modal } from './Dialog'
import { TrashIcon } from './Icons'

/* ------------------------------------------------------------------
   Repeat selection
   ------------------------------------------------------------------ */

type RepeatSel = { kind: 'none' } | { kind: 'preset'; key: PresetKey } | { kind: 'rule'; rrule: string }

function initialRepeat(rrule: string | null, date: string): RepeatSel {
  if (!rrule) return { kind: 'none' }
  const preset = presetRules(date).find((p) => p.rrule === rrule)
  return preset ? { kind: 'preset', key: preset.key } : { kind: 'rule', rrule }
}

function ruleOf(sel: RepeatSel, date: string): string | null {
  if (sel.kind === 'none') return null
  if (sel.kind === 'rule') return sel.rrule
  const presets = presetRules(date)
  // A "monthly on the 5th/last weekday" preset may not exist for a new date; fall back to the day of month.
  return (presets.find((p) => p.key === sel.key) ?? presets.find((p) => p.key === 'monthlyDay'))!.rrule
}

/* ------------------------------------------------------------------
   Scope chooser (this / this and following / all), like Google Calendar
   ------------------------------------------------------------------ */

export function ScopeDialog({
  kind,
  scopes,
  onChoose,
  onClose
}: {
  kind: 'edit' | 'delete'
  scopes: readonly EditScope[]
  onChoose: (scope: EditScope) => void
  onClose: () => void
}): React.JSX.Element {
  const { t } = useI18n()
  const [scope, setScope] = useState<EditScope>(scopes[0])
  const name = useId()
  return (
    <Modal
      title={t(kind === 'edit' ? 'scope.editTitle' : 'scope.deleteTitle')}
      onClose={onClose}
      width="26rem"
      testId="scope-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onChoose(scope)} autoFocus>
            {kind === 'edit' ? t('common.save') : t('common.delete')}
          </button>
        </>
      }
    >
      <fieldset className="flex flex-col">
        <legend className="sr-only">{t(kind === 'edit' ? 'scope.editTitle' : 'scope.deleteTitle')}</legend>
        {scopes.map((s) => (
          <label key={s} className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="radio"
              className="box"
              name={name}
              value={s}
              checked={scope === s}
              onChange={() => setScope(s)}
            />
            <span>{t(`scope.${s}`)}</span>
          </label>
        ))}
      </fieldset>
    </Modal>
  )
}

/* ------------------------------------------------------------------
   Custom repeat
   ------------------------------------------------------------------ */

const WEEK_FROM: Record<WeekStart, Weekday[]> = {
  mon: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'],
  sun: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
}
const UNIT_FOR: Record<Freq, 'custom.unitDay' | 'custom.unitWeek' | 'custom.unitMonth' | 'custom.unitYear'> = {
  DAILY: 'custom.unitDay',
  WEEKLY: 'custom.unitWeek',
  MONTHLY: 'custom.unitMonth',
  YEARLY: 'custom.unitYear'
}

type MonthlyMode = 'day' | 'nth' | 'last'
type EndMode = 'never' | 'until' | 'count'

interface CustomState {
  freq: Freq
  interval: number
  days: Weekday[]
  monthly: MonthlyMode
  end: EndMode
  until: string
  count: number
}

function customFrom(rrule: string | null, date: string): CustomState {
  const startDay = WEEKDAY_CODES[parseISODate(date).getDay()]
  const r = tryParseRRule(rrule)
  const base: CustomState = {
    freq: 'WEEKLY',
    interval: 1,
    days: [startDay],
    monthly: 'day',
    end: 'never',
    until: date,
    count: 10
  }
  if (!r) return base
  const plainDays = r.byDay?.filter((b) => b.n === undefined).map((b) => b.day) ?? []
  const nth = r.byDay?.find((b) => b.n !== undefined)
  return {
    ...base,
    freq: r.freq,
    interval: r.interval,
    days: plainDays.length ? plainDays : [startDay],
    monthly: nth ? (nth.n === -1 ? 'last' : 'nth') : 'day',
    end: r.count !== undefined ? 'count' : r.until ? 'until' : 'never',
    until: r.until ?? date,
    count: r.count ?? 10
  }
}

function customToRule(c: CustomState, date: string): string {
  const w = weekOfMonth(date)
  const rule: Rule = { freq: c.freq, interval: Math.max(1, Math.min(1000, Math.round(c.interval) || 1)) }
  if (c.freq === 'WEEKLY') rule.byDay = c.days.map((day): ByDay => ({ day }))
  if (c.freq === 'MONTHLY') {
    if (c.monthly === 'day') rule.byMonthDay = [Number(date.slice(8, 10))]
    else rule.byDay = [{ day: w.weekday, n: c.monthly === 'last' ? -1 : Math.min(w.n, 4) }]
  }
  if (c.end === 'count') rule.count = Math.max(1, Math.min(10_000, Math.round(c.count) || 1))
  if (c.end === 'until' && isValidISODate(c.until)) rule.until = c.until < date ? date : c.until
  return formatRRule(rule)
}

function CustomRepeatDialog({
  date,
  rrule,
  onDone,
  onClose
}: {
  date: string
  rrule: string | null
  onDone: (rrule: string) => void
  onClose: () => void
}): React.JSX.Element {
  const i = useI18n()
  const { t, tn, fmt } = i
  const weekStart = useData((s) => s.settings.weekStart)
  const [c, setC] = useState(() => customFrom(rrule, date))
  const update = (patch: Partial<CustomState>): void => setC((prev) => ({ ...prev, ...patch }))
  const w = weekOfMonth(date)
  const ids = { interval: useId(), unit: useId(), monthly: useId(), until: useId(), count: useId(), end: useId() }
  const preview = i.describe(customToRule(c, date), date)

  return (
    <Modal
      title={t('custom.title')}
      onClose={onClose}
      width="30rem"
      testId="custom-repeat"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onDone(customToRule(c, date))}>
            {t('custom.done')}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <label className="label-caps" htmlFor={ids.interval}>
            {t('custom.every')}
          </label>
          <div className="flex gap-2">
            <input
              id={ids.interval}
              type="number"
              min={1}
              max={1000}
              className="field w-24 font-sans"
              value={c.interval}
              onChange={(e) => update({ interval: Number(e.target.value) })}
            />
            <select
              id={ids.unit}
              aria-label={t('custom.every')}
              className="field flex-1 font-sans"
              value={c.freq}
              onChange={(e) => update({ freq: e.target.value as Freq })}
            >
              {(Object.keys(UNIT_FOR) as Freq[]).map((f) => (
                <option key={f} value={f}>
                  {tn(UNIT_FOR[f], Math.max(1, c.interval || 1)).replace(/^\d+\s*/, '')}
                </option>
              ))}
            </select>
          </div>
        </div>

        {c.freq === 'WEEKLY' && (
          <div className="flex flex-col gap-1">
            <span className="label-caps">{t('custom.repeatOn')}</span>
            <div className="flex" role="group" aria-label={t('custom.repeatOn')}>
              {WEEK_FROM[weekStart].map((d, idx) => {
                const on = c.days.includes(d)
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    aria-label={fmt.weekdayName(d, 'long')}
                    title={fmt.weekdayName(d, 'long')}
                    className={`btn btn-sm flex-1 px-0 ${idx > 0 ? '-ms-[2px]' : ''}`}
                    onClick={() => {
                      const next = on ? c.days.filter((x) => x !== d) : [...c.days, d]
                      if (next.length) update({ days: next })
                    }}
                  >
                    {fmt.weekdayName(d, 'short')}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {c.freq === 'MONTHLY' && (
          <Field label={t('custom.monthlyOn')} htmlFor={ids.monthly}>
            <select
              id={ids.monthly}
              className="field font-sans"
              value={c.monthly}
              onChange={(e) => update({ monthly: e.target.value as MonthlyMode })}
            >
              <option value="day">{t('repeat.monthlyDay', { n: Number(date.slice(8, 10)) })}</option>
              {w.n <= 4 && (
                <option value="nth">
                  {t('repeat.monthlyNth', {
                    nth: t(`nth.${w.n}` as 'nth.1'),
                    day: fmt.weekdayName(w.weekday, 'long')
                  })}
                </option>
              )}
              {w.isLast && (
                <option value="last">
                  {t('repeat.monthlyNth', { nth: t('nth.last'), day: fmt.weekdayName(w.weekday, 'long') })}
                </option>
              )}
            </select>
          </Field>
        )}

        <fieldset className="flex flex-col gap-1">
          <legend className="label-caps mb-1">{t('custom.ends')}</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="radio"
              className="box"
              name={ids.end}
              checked={c.end === 'never'}
              onChange={() => update({ end: 'never' })}
            />
            {t('custom.never')}
          </label>
          <div className="flex min-h-11 items-center gap-3">
            <input
              type="radio"
              className="box"
              name={ids.end}
              id={`${ids.end}-until`}
              checked={c.end === 'until'}
              onChange={() => update({ end: 'until' })}
            />
            <label htmlFor={`${ids.end}-until`} className="w-20 cursor-pointer">
              {t('custom.onDate')}
            </label>
            <input
              id={ids.until}
              type="date"
              aria-label={t('custom.onDate')}
              className="field font-sans text-sm"
              value={c.until}
              min={date}
              disabled={c.end !== 'until'}
              onChange={(e) => update({ until: e.target.value })}
            />
          </div>
          <div className="flex min-h-11 items-center gap-3">
            <input
              type="radio"
              className="box"
              name={ids.end}
              id={`${ids.end}-count`}
              checked={c.end === 'count'}
              onChange={() => update({ end: 'count' })}
            />
            <label htmlFor={`${ids.end}-count`} className="w-20 cursor-pointer">
              {t('custom.after')}
            </label>
            <input
              id={ids.count}
              type="number"
              min={1}
              max={10000}
              aria-label={t('custom.after')}
              className="field w-24 font-sans text-sm"
              value={c.count}
              disabled={c.end !== 'count'}
              onChange={(e) => update({ count: Number(e.target.value) })}
            />
            <span className="text-gray-3">
              {tn('custom.occurrences', Math.max(1, c.count || 1)).replace(/^\d+\s*/, '')}
            </span>
          </div>
        </fieldset>

        <p className="border-t-2 border-gray-1 pt-3 text-sm text-gray-3" aria-live="polite">
          {preview}
        </p>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------
   Event editor
   ------------------------------------------------------------------ */

export type EventDialogTarget = { kind: 'new'; date: string } | { kind: 'edit'; occurrence: Occurrence }

function repeatOptions(i: I18n, date: string, sel: RepeatSel): { value: string; label: string }[] {
  const opts = [{ value: 'none', label: i.t('repeat.none') }]
  for (const p of presetRules(date)) opts.push({ value: `preset:${p.key}`, label: i.describe(p.rrule, date) })
  if (sel.kind === 'rule') opts.push({ value: 'rule', label: i.describe(sel.rrule, date) })
  opts.push({ value: 'custom', label: i.t('repeat.custom') })
  return opts
}

const selValue = (sel: RepeatSel): string =>
  sel.kind === 'none' ? 'none' : sel.kind === 'rule' ? 'rule' : `preset:${sel.key}`

export function EventDialog({
  target,
  onClose
}: {
  target: EventDialogTarget
  onClose: () => void
}): React.JSX.Element {
  const i = useI18n()
  const { t } = i
  const original: CalendarEvent | null = target.kind === 'edit' ? target.occurrence.event : null
  const occDate = target.kind === 'edit' ? target.occurrence.date : target.date

  const [title, setTitle] = useState(original?.title ?? '')
  const [date, setDate] = useState(occDate)
  const [allDay, setAllDay] = useState(original ? original.time === null : true)
  const [start, setStart] = useState(original?.time ?? '09:00')
  const [end, setEnd] = useState(original?.end_time ?? '')
  const [location, setLocation] = useState(original?.location ?? '')
  const [repeat, setRepeat] = useState<RepeatSel>(() => initialRepeat(original?.rrule ?? null, occDate))
  const [repeatTouched, setRepeatTouched] = useState(false)
  const [custom, setCustom] = useState(false)
  const [scopeFor, setScopeFor] = useState<null | { kind: 'edit'; patch: EventUpdate } | { kind: 'delete' }>(null)
  const ids = { title: useId(), date: useId(), start: useId(), end: useId(), location: useId(), repeat: useId() }

  const validDate = isValidISODate(date)
  const rrule = validDate ? ruleOf(repeat, date) : null
  const options = useMemo(
    () => repeatOptions(i, validDate ? date : occDate, repeat),
    [i, date, validDate, occDate, repeat]
  )

  const values = {
    title: title.trim(),
    date,
    time: allDay ? null : start || null,
    end_time: allDay || !start || !end || end <= start ? null : end,
    location: location.trim()
  }
  const canSave = values.title.length > 0 && validDate

  const buildPatch = (): EventUpdate => {
    if (!original) return {}
    const patch: EventUpdate = {}
    if (values.title !== original.title) patch.title = values.title
    if (values.date !== occDate) patch.date = values.date
    if (values.time !== original.time) patch.time = values.time
    if (values.end_time !== original.end_time) patch.end_time = values.end_time
    if (values.location !== original.location) patch.location = values.location
    // Only a change the user made in the Repeat menu counts; moving the date alone keeps the rule.
    if (repeatTouched && rrule !== original.rrule) patch.rrule = rrule
    return patch
  }

  const save = async (): Promise<void> => {
    if (!canSave) return
    if (!original) {
      const created = await eventActions.create({ ...values, rrule })
      if (created) onClose()
      return
    }
    const patch = buildPatch()
    if (Object.keys(patch).length === 0) {
      onClose()
      return
    }
    if (original.rrule) {
      setScopeFor({ kind: 'edit', patch })
      return
    }
    if (await eventActions.updateOccurrence(original.id, occDate, 'all', patch)) onClose()
  }

  const applyScope = async (scope: EditScope): Promise<void> => {
    if (!original || !scopeFor) return
    if (scopeFor.kind === 'delete') {
      setScopeFor(null)
      onClose()
      await eventActions.removeOccurrence(original, occDate, scope)
      return
    }
    const ok = await eventActions.updateOccurrence(original.id, occDate, scope, scopeFor.patch)
    setScopeFor(null)
    if (ok) onClose()
  }

  const remove = async (): Promise<void> => {
    if (!original) return
    if (original.rrule) {
      setScopeFor({ kind: 'delete' })
      return
    }
    onClose()
    await eventActions.removeOccurrence(original, occDate, 'all')
  }

  return (
    <>
      <Modal
        title={t(original ? 'event.editTitle' : 'event.newTitle')}
        onClose={onClose}
        width="34rem"
        testId="event-dialog"
        footerStart={
          original && (
            <button type="button" className="btn" onClick={() => void remove()}>
              <TrashIcon size={18} />
              {t('common.delete')}
            </button>
          )
        }
        footer={
          <>
            <button type="button" className="btn" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" form={ids.title + '-form'} className="btn btn-primary" disabled={!canSave}>
              {t('common.save')}
            </button>
          </>
        }
      >
        <form
          id={ids.title + '-form'}
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Field label={t('event.title')} htmlFor={ids.title}>
            <input
              id={ids.title}
              className="field text-lg"
              placeholder={t('event.titlePlaceholder')}
              maxLength={500}
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <div className="flex items-end gap-3">
            <Field label={t('event.date')} htmlFor={ids.date}>
              <input
                id={ids.date}
                type="date"
                required
                className="field w-44 font-sans text-sm"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="checkbox" className="box" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
              {t('event.allDay')}
            </label>
          </div>

          {!allDay && (
            <div className="flex gap-3">
              <Field label={t('event.start')} htmlFor={ids.start}>
                <input
                  id={ids.start}
                  type="time"
                  className="field w-36 font-sans text-sm"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </Field>
              <Field label={t('event.end')} htmlFor={ids.end}>
                <input
                  id={ids.end}
                  type="time"
                  className="field w-36 font-sans text-sm"
                  value={end}
                  min={start}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </Field>
            </div>
          )}

          <Field label={t('event.repeat')} htmlFor={ids.repeat}>
            <select
              id={ids.repeat}
              className="field font-sans text-sm"
              value={selValue(repeat)}
              onChange={(e) => {
                const v = e.target.value
                if (v === 'custom') return setCustom(true)
                setRepeatTouched(true)
                if (v === 'none') setRepeat({ kind: 'none' })
                else if (v.startsWith('preset:')) setRepeat({ kind: 'preset', key: v.slice(7) as PresetKey })
              }}
            >
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label={t('event.location')} htmlFor={ids.location}>
            <input
              id={ids.location}
              className="field"
              placeholder={t('event.locationPlaceholder')}
              maxLength={500}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </Field>
        </form>
      </Modal>

      {custom && (
        <CustomRepeatDialog
          date={validDate ? date : occDate}
          rrule={rrule}
          onClose={() => setCustom(false)}
          onDone={(r) => {
            setCustom(false)
            setRepeatTouched(true)
            setRepeat({ kind: 'rule', rrule: r })
          }}
        />
      )}

      {scopeFor && (
        <ScopeDialog
          kind={scopeFor.kind}
          // Changing the repeat rule of a single occurrence makes no sense, like in Google Calendar.
          scopes={
            scopeFor.kind === 'edit' && scopeFor.patch.rrule !== undefined
              ? ['following', 'all']
              : ['this', 'following', 'all']
          }
          onClose={() => setScopeFor(null)}
          onChoose={(s) => void applyScope(s)}
        />
      )}
    </>
  )
}
