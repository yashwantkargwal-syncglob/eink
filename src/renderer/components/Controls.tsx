import type { ReactNode } from 'react'
import type { Priority } from '@shared/types'
import { useI18n } from '../i18n'
import { CheckIcon } from './Icons'

/* ---------------- Segmented control ---------------- */

export interface SegmentOption<T> {
  value: T
  label: string
}

interface SegmentedProps<T> {
  label: string
  value: T
  options: readonly SegmentOption<T>[]
  onChange: (v: T) => void
  size?: 'sm' | 'md'
  fill?: boolean
}

/** A row of joined buttons. The chosen one is inverted and has aria-pressed="true". */
export function Segmented<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
  size = 'md',
  fill = false
}: SegmentedProps<T>): React.JSX.Element {
  return (
    <div role="group" aria-label={label} className={`flex ${fill ? 'w-full' : 'w-fit'}`}>
      {options.map((o, i) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`btn ${size === 'sm' ? 'btn-sm' : ''} ${fill ? 'flex-1' : ''} ${i > 0 ? '-ml-[2px]' : ''}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/* ---------------- Checkbox ---------------- */

interface CheckboxProps {
  checked: boolean
  onChange: () => void
  label: string
}

/** Square ink checkbox with a 44px click target. */
export function Checkbox({ checked, onChange, label }: CheckboxProps): React.JSX.Element {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className="group flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"
    >
      <span
        className={`flex h-[22px] w-[22px] items-center justify-center border-2 border-ink ${
          checked ? 'bg-ink text-paper' : 'bg-paper text-ink group-hover:bg-gray-1'
        }`}
      >
        {checked && <CheckIcon size={16} strokeWidth={3} />}
      </span>
    </button>
  )
}

/* ---------------- Priority bars ---------------- */

const PRIORITY_KEY = { 1: 'priority.low', 2: 'priority.medium', 3: 'priority.high' } as const

interface PriorityBarsProps {
  priority: Priority
  /** If given, the bars become a button that cycles the priority. */
  onCycle?: () => void
}

export function PriorityBars({ priority, onCycle }: PriorityBarsProps): React.JSX.Element {
  const { t } = useI18n()
  const name = t(PRIORITY_KEY[priority])
  const bars = (
    <span className="flex items-end gap-[3px]" aria-hidden="true">
      {[1, 2, 3].map((n) => (
        <span key={n} className={`w-[5px] ${n <= priority ? 'bg-ink' : 'bg-gray-1'}`} style={{ height: 6 + n * 4 }} />
      ))}
    </span>
  )
  if (!onCycle) {
    return (
      <span className="flex h-11 w-11 items-center justify-center" title={t('priority.aria', { name })}>
        {bars}
        <span className="sr-only">{t('priority.aria', { name })}</span>
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={onCycle}
      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center hover:bg-gray-1"
      aria-label={t('priority.cycleAria', { name })}
      title={t('priority.aria', { name })}
    >
      {bars}
    </button>
  )
}

/* ---------------- Misc ---------------- */

export function EmptyState({ title, children }: { title: string; children?: ReactNode }): React.JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-gray-1 px-6 py-10 text-center">
      <p className="text-lg font-semibold">{title}</p>
      {children && <p className="max-w-sm text-sm text-gray-3">{children}</p>}
    </div>
  )
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }): React.JSX.Element {
  return (
    <div className="mb-3 flex items-baseline justify-between border-b-2 border-ink pb-1.5">
      <h2 className="label-caps text-ink">{children}</h2>
      {aside && <span className="text-sm text-gray-3">{aside}</span>}
    </div>
  )
}
