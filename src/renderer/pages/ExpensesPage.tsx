import { useMemo, useState } from 'react'
import { addDays, daysInMonth, isValidISODate, parseISODate } from '@shared/date'
import { parseAmount } from '@shared/i18n'
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type ExpenseKind
} from '@shared/types'
import { AppFrame } from '../components/AppFrame'
import { EmptyState, SectionTitle, Segmented } from '../components/Controls'
import { ChevronLeft, ChevronRight, TrashIcon } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { expenses as actions, useData } from '../store/data'

const CHART_HEIGHT = 140

function AddExpense({ today }: { today: string }): React.JSX.Element {
  const { t, fmt } = useI18n()
  const currency = useData((s) => s.settings.currency)
  const [kind, setKind] = useState<ExpenseKind>('expense')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState<ExpenseCategory>('food')
  const categories: readonly ExpenseCategory[] = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  const changeKind = (k: ExpenseKind): void => {
    setKind(k)
    setCategory(k === 'income' ? 'salary' : 'food')
  }
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const parsed = parseAmount(amount)
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (parsed === null || !isValidISODate(date)) return
    if (await actions.create({ kind, amount: parsed, category, date, note: note.trim() })) {
      setAmount('')
      setNote('')
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap gap-2" aria-label={t('expenses.add')}>
      <Segmented
        label={t('expenses.kind')}
        value={kind}
        onChange={changeKind}
        options={[
          { value: 'expense', label: t('expenses.kindExpense') },
          { value: 'income', label: t('expenses.kindIncome') }
        ]}
      />
      <label className="relative flex w-40 items-center">
        <span className="pointer-events-none absolute start-3 font-sans text-gray-3" aria-hidden="true">
          {fmt.currencySymbol(currency)}
        </span>
        <input
          inputMode="decimal"
          className="field w-full ps-8 text-lg"
          placeholder="0.00"
          aria-label={t('expenses.amount')}
          aria-invalid={amount !== '' && parsed === null}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <select
        className="field w-40 font-sans text-sm"
        aria-label={t('expenses.category')}
        value={category}
        onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
      >
        {categories.map((c) => (
          <option key={c} value={c}>
            {t(`cat.${c}`)}
          </option>
        ))}
      </select>
      <input
        type="date"
        className="field w-44 font-sans text-sm"
        aria-label={t('event.date')}
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <input
        className="field min-w-40 flex-1"
        placeholder={t('expenses.note')}
        aria-label={t('expenses.note')}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <button type="submit" className="btn btn-primary px-6" disabled={parsed === null}>
        {t('common.add')}
      </button>
    </form>
  )
}

/** Spending per category as horizontal ink bars, largest first, each labelled with its amount. */
function CategoryBars({
  items,
  total,
  label
}: {
  items: { category: ExpenseCategory; amount: number }[]
  total: number
  label: string
}): React.JSX.Element {
  const { t, fmt } = useI18n()
  const currency = useData((s) => s.settings.currency)
  const max = Math.max(1, ...items.map((x) => x.amount))
  return (
    <ul className="flex flex-col gap-2" aria-label={label}>
      {items.map(({ category, amount }) => (
        <li key={category} className="grid grid-cols-[8rem_1fr_auto] items-center gap-3" data-testid="category-row">
          <span className="truncate text-sm">{t(`cat.${category}`)}</span>
          <span className="h-4 bg-transparent" aria-hidden="true">
            <span className="block h-full bg-ink" style={{ width: `${(amount / max) * 100}%`, minWidth: 2 }} />
          </span>
          <span className="tnum min-w-28 text-end font-sans text-sm">
            {fmt.money(amount, currency)}
            <span className="ms-2 text-xs text-gray-3">{Math.round((amount / total) * 100)}%</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Spending per day of the month: one series of ink bars, the highest day's amount on the top line, details on hover. */
function DailyChart({ days, today }: { days: { date: string; amount: number }[]; today: string }): React.JSX.Element {
  const { t, fmt } = useI18n()
  const currency = useData((s) => s.settings.currency)
  const [active, setActive] = useState<string | null>(null)
  const max = Math.max(1, ...days.map((d) => d.amount))
  return (
    <figure className="m-0 pt-6" aria-label={t('expenses.perDay')}>
      <div className="relative flex gap-[2px] border-b-2 border-ink" style={{ height: CHART_HEIGHT }}>
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-gray-1" aria-hidden="true" />
        <span
          className="tnum pointer-events-none absolute -top-5 end-0 font-sans text-xs text-gray-2"
          aria-hidden="true"
        >
          {fmt.money(max, currency)}
        </span>
        {days.map((d) => {
          const h = Math.round((d.amount / max) * (CHART_HEIGHT - 8))
          const label = `${fmt.shortDate(d.date, today)}: ${fmt.money(d.amount, currency)}`
          return (
            <div
              key={d.date}
              className="relative flex min-w-0 flex-1 cursor-default flex-col justify-end outline-offset-2 hover:bg-gray-1"
              tabIndex={0}
              role="img"
              aria-label={label}
              onMouseEnter={() => setActive(d.date)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(d.date)}
              onBlur={() => setActive(null)}
            >
              {h > 0 && <span className="mx-auto block w-full max-w-6 bg-ink" style={{ height: h }} />}
              {active === d.date && (
                <div
                  className="absolute bottom-full start-1/2 z-10 mb-2 w-max -translate-x-1/2 border-2 border-ink bg-paper px-3 py-2 font-sans text-xs rtl:translate-x-1/2"
                  aria-hidden="true"
                >
                  {label}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="mt-1 flex gap-[2px]" aria-hidden="true">
        {days.map((d) => {
          const n = parseISODate(d.date).getDate()
          const show = n === 1 || n % 5 === 0
          return (
            <span
              key={d.date}
              className={`tnum min-w-0 flex-1 text-center font-sans text-[0.625rem] ${d.date === today ? 'font-bold text-ink underline' : 'text-gray-3'}`}
            >
              {show || d.date === today ? n : ''}
            </span>
          )
        })}
      </div>
      <table className="sr-only">
        <caption>{t('expenses.perDay')}</caption>
        <tbody>
          {days
            .filter((d) => d.amount > 0)
            .map((d) => (
              <tr key={d.date}>
                <th scope="row">{fmt.shortDate(d.date, today)}</th>
                <td>{fmt.money(d.amount, currency)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </figure>
  )
}

/** A day in the list: its name, what went out and what came in. */
function DayHeading({ date, items, today }: { date: string; items: Expense[]; today: string }): React.JSX.Element {
  const { fmt } = useI18n()
  const currency = useData((s) => s.settings.currency)
  const sum = (kind: Expense['kind']): number => items.filter((e) => e.kind === kind).reduce((s, e) => s + e.amount, 0)
  const spent = sum('expense')
  const income = sum('income')
  return (
    <p className="label-caps mb-1">
      {fmt.relativeDay(date, today)}
      {spent > 0 && <span className="tnum"> · {fmt.money(spent, currency)}</span>}
      {income > 0 && <span className="tnum"> · +{fmt.money(income, currency)}</span>}
    </p>
  )
}

export function ExpensesPage(): React.JSX.Element {
  const { t, tn, fmt } = useI18n()
  const today = useToday()
  const currency = useData((s) => s.settings.currency)
  const all = useData((s) => s.expenses)
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [y, m] = month.split('-').map(Number) as [number, number]

  const shift = (step: number): void => {
    const d = new Date(y, m - 1 + step, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  const data = useMemo(() => {
    const entries = all.filter((e) => e.date.startsWith(month))
    const list = entries.filter((e) => e.kind === 'expense')
    const incomeList = entries.filter((e) => e.kind === 'income')
    const prevD = new Date(y, m - 2, 1)
    const prevKey = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`
    const prevTotal = all
      .filter((e) => e.kind === 'expense' && e.date.startsWith(prevKey))
      .reduce((s, e) => s + e.amount, 0)
    const total = list.reduce((s, e) => s + e.amount, 0)
    const income = incomeList.reduce((s, e) => s + e.amount, 0)
    const groupByCategory = (items: Expense[]): { category: ExpenseCategory; amount: number }[] => {
      const cats = new Map<ExpenseCategory, number>()
      for (const e of items) cats.set(e.category, (cats.get(e.category) ?? 0) + e.amount)
      return [...cats.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount)
    }
    const byCategory = groupByCategory(list)
    const incomeByCategory = groupByCategory(incomeList)
    const first = `${month}-01`
    const n = daysInMonth(y, m - 1)
    const perDay = new Map<string, number>()
    for (const e of list) perDay.set(e.date, (perDay.get(e.date) ?? 0) + e.amount)
    const days = Array.from({ length: n }, (_, k) => {
      const date = addDays(first, k)
      return { date, amount: perDay.get(date) ?? 0 }
    })
    const byDate = new Map<string, Expense[]>()
    for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e])
    return { entries, list, total, income, prevTotal, byCategory, incomeByCategory, days, byDate }
  }, [all, month, y, m])

  const isCurrent = month === today.slice(0, 7)
  const change = data.prevTotal > 0 ? Math.round(((data.total - data.prevTotal) / data.prevTotal) * 100) : null

  return (
    <AppFrame
      testId="expenses-page"
      aside={
        <div className="ms-auto flex items-center gap-1">
          <button
            type="button"
            className="icon-btn"
            aria-label={t('expenses.prevMonth')}
            title={t('expenses.prevMonth')}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} className="rtl:-scale-x-100" />
          </button>
          <h2 className="min-w-40 text-center text-xl font-semibold" data-testid="expenses-month">
            {fmt.monthName(m - 1)} <span className="tnum font-normal text-gray-3">{y}</span>
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('expenses.nextMonth')}
            title={t('expenses.nextMonth')}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} className="rtl:-scale-x-100" />
          </button>
          {!isCurrent && (
            <button type="button" className="btn btn-sm" onClick={() => setMonth(today.slice(0, 7))}>
              {t('progress.now')}
            </button>
          )}
        </div>
      }
    >
      <AddExpense today={today} />

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
          <div>
            <p className="label-caps mb-1">{t('expenses.spent')}</p>
            <p className="tnum font-sans text-5xl leading-none font-semibold" data-testid="expenses-total">
              {fmt.money(data.total, currency)}
            </p>
          </div>
          {data.income > 0 && (
            <>
              <div>
                <p className="label-caps mb-1">{t('expenses.income')}</p>
                <p className="tnum font-sans text-3xl leading-none" data-testid="expenses-income">
                  {fmt.money(data.income, currency)}
                </p>
              </div>
              <div>
                <p className="label-caps mb-1">{t('expenses.balance')}</p>
                <p className="tnum font-sans text-3xl leading-none font-semibold" data-testid="expenses-balance">
                  {data.income < data.total ? '−' : ''}
                  {fmt.money(Math.abs(data.income - data.total), currency)}
                </p>
              </div>
            </>
          )}
        </div>
        <p className="font-sans text-sm text-gray-3">
          {tn('expenses.count', data.list.length)}
          {' · '}
          {change === null
            ? t('expenses.vsNone')
            : change > 0
              ? t('expenses.vsUp', { pct: change })
              : change < 0
                ? t('expenses.vsDown', { pct: -change })
                : t('expenses.vsSame')}
        </p>
      </div>

      {data.entries.length === 0 ? (
        <EmptyState title={t('expenses.emptyTitle')}>{t('expenses.emptyHint')}</EmptyState>
      ) : (
        <>
          {data.list.length > 0 && (
            <>
              <section>
                <SectionTitle>{t('expenses.byCategory')}</SectionTitle>
                <CategoryBars items={data.byCategory} total={data.total} label={t('expenses.byCategory')} />
              </section>
              <section>
                <SectionTitle>{t('expenses.perDay')}</SectionTitle>
                <DailyChart days={data.days} today={today} />
              </section>
            </>
          )}
          {data.incomeByCategory.length > 0 && (
            <section>
              <SectionTitle>{t('expenses.incomeByCategory')}</SectionTitle>
              <CategoryBars items={data.incomeByCategory} total={data.income} label={t('expenses.incomeByCategory')} />
            </section>
          )}
          <section>
            <SectionTitle>{t('expenses.list')}</SectionTitle>
            <ul>
              {[...data.byDate.entries()].map(([date, items]) => (
                <li key={date} className="border-b border-gray-1 py-2">
                  <DayHeading date={date} items={items} today={today} />
                  <ul>
                    {items.map((e) => {
                      const sign = e.kind === 'income' ? '+' : ''
                      const label = `${e.kind === 'income' ? `${t('expenses.kindIncome')} · ` : ''}${t(`cat.${e.category}`)}${e.note ? ` · ${e.note}` : ''}`
                      return (
                        <li
                          key={e.id}
                          className="flex min-h-11 items-center gap-3"
                          data-testid={e.kind === 'income' ? 'income-row' : 'expense-row'}
                        >
                          <span className="w-28 shrink-0 truncate font-sans text-sm text-gray-3">
                            {t(`cat.${e.category}`)}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{e.note}</span>
                          <span className={`tnum font-sans ${e.kind === 'income' ? 'underline' : 'font-semibold'}`}>
                            {sign}
                            {fmt.money(e.amount, currency)}
                          </span>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`${t('common.delete')}: ${label}`}
                            title={t('common.delete')}
                            onClick={() => void actions.remove(e, `${sign}${fmt.money(e.amount, currency)} ${label}`)}
                          >
                            <TrashIcon size={18} />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </AppFrame>
  )
}
