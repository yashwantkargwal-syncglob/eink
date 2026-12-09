import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppInfo, Settings } from '@shared/types'
import { Segmented, type SegmentOption } from '../components/Controls'
import { api, call } from '../lib/api'
import { loadAll, updateSettings, useData } from '../store/data'
import { showToast } from '../store/ui'

function Group({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section aria-label={title} className="mb-10">
      <h2 className="label-caps mb-1 border-b-2 border-ink pb-1.5 text-ink">{title}</h2>
      <div>{children}</div>
    </section>
  )
}

function Row({
  label,
  description,
  children
}: {
  label: string
  description: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="flex min-h-[4.5rem] items-center justify-between gap-6 border-b border-gray-1 py-3">
      <div className="min-w-0">
        <p className="font-semibold">{label}</p>
        <p className="text-sm text-gray-3">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function SettingControl<K extends keyof Settings>({
  name,
  label,
  options
}: {
  name: K
  label: string
  options: readonly SegmentOption<Settings[K]>[]
}): React.JSX.Element {
  const value = useData((s) => s.settings[name])
  return (
    <Segmented
      label={label}
      value={value}
      options={options}
      size="sm"
      onChange={(v) => void updateSettings({ [name]: v } as Partial<Settings>)}
    />
  )
}

const ON_OFF = [
  { value: true, label: 'On' },
  { value: false, label: 'Off' }
] as const

const SHORTCUTS: [string, string][] = [
  ['1 – 5', 'Switch page: Clock, Tasks, Calendar, Notes, Focus'],
  [',', 'Open settings'],
  ['Esc', 'Close settings'],
  ['N', 'New task'],
  ['Space', 'Start or pause the timer (on Focus)'],
  ['Ctrl/⌘ + F', 'Search tasks'],
  ['Enter / Esc', 'Save / cancel while editing a task']
]

function ResetButton(): React.JSX.Element {
  const [armed, setArmed] = useState(false)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    []
  )
  const click = async (): Promise<void> => {
    if (!armed) {
      setArmed(true)
      timer.current = window.setTimeout(() => setArmed(false), 4000)
      return
    }
    if (timer.current) window.clearTimeout(timer.current)
    setArmed(false)
    const ok = await call(() => api.data.reset().then(() => true), { save: true })
    if (ok) {
      await loadAll()
      showToast('All data was reset')
    }
  }
  return (
    <button
      type="button"
      className={`btn btn-sm w-56 ${armed ? 'btn-primary' : ''}`}
      onClick={() => void click()}
      aria-live="polite"
    >
      {armed ? 'Click again to erase all' : 'Reset all data'}
    </button>
  )
}

export function SettingsPage(): React.JSX.Element {
  const fullscreen = useData((s) => s.fullscreen)
  const [info, setInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    void call(() => api.app.info()).then((i) => i && setInfo(i))
  }, [])

  const exportData = async (): Promise<void> => {
    const res = await call(() => api.data.export())
    if (res && !res.canceled) showToast(`Backup saved to ${res.path}`)
  }

  const importData = async (): Promise<void> => {
    const res = await call(() => api.data.import(), { save: true })
    if (res && !res.canceled && res.counts) {
      await loadAll()
      showToast(`Imported ${res.counts.tasks} tasks, ${res.counts.events} events and ${res.counts.notes} notes`)
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-10 py-8" data-testid="settings-page">
      <Group title="Display">
        <Row label="Theme" description="System follows your operating system’s light or dark mode.">
          <SettingControl
            name="theme"
            label="Theme"
            options={[
              { value: 'system', label: 'System' },
              { value: 'paper', label: 'Paper' },
              { value: 'night', label: 'Night' }
            ]}
          />
        </Row>
        <Row label="Typeface" description="The font used for all text.">
          <SettingControl
            name="typeface"
            label="Typeface"
            options={[
              { value: 'serif', label: 'Serif' },
              { value: 'sans', label: 'Sans' },
              { value: 'mono', label: 'Mono' }
            ]}
          />
        </Row>
        <Row label="Text size" description="Scales all text and controls.">
          <SettingControl
            name="textSize"
            label="Text size"
            options={[
              { value: 's', label: 'S' },
              { value: 'm', label: 'M' },
              { value: 'l', label: 'L' }
            ]}
          />
        </Row>
        <Row label="Paper grain" description="A faint paper texture over the screen.">
          <SettingControl name="grain" label="Paper grain" options={ON_OFF} />
        </Row>
        <Row label="Full screen" description="Fill the whole screen, like a dedicated device.">
          <Segmented
            label="Full screen"
            value={fullscreen}
            options={ON_OFF}
            size="sm"
            onChange={(on) => void call(() => api.window.setFullScreen(on))}
          />
        </Row>
      </Group>

      <Group title="Refresh">
        <Row
          label="Page turn"
          description="Full flash clears the screen like e-paper. Partial is a light flicker. Instant has none."
        >
          <SettingControl
            name="pageTurn"
            label="Page turn"
            options={[
              { value: 'full', label: 'Full flash' },
              { value: 'partial', label: 'Partial' },
              { value: 'instant', label: 'Instant' }
            ]}
          />
        </Row>
      </Group>

      <Group title="Clock">
        <Row label="Clock face" description="Classic numerals, Roman numerals, or just ticks.">
          <SettingControl
            name="clockFace"
            label="Clock face"
            options={[
              { value: 'classic', label: 'Classic' },
              { value: 'roman', label: 'Roman' },
              { value: 'minimal', label: 'Minimal' }
            ]}
          />
        </Row>
        <Row label="Time format" description="Used everywhere times are shown.">
          <SettingControl
            name="hour12"
            label="Time format"
            options={[
              { value: false, label: '24-hour' },
              { value: true, label: '12-hour' }
            ]}
          />
        </Row>
        <Row label="Second hand" description="Redraws the clock every second instead of every minute.">
          <SettingControl name="secondHand" label="Second hand" options={ON_OFF} />
        </Row>
      </Group>

      <Group title="Calendar & Focus">
        <Row label="Week starts on" description="First column of the month grid.">
          <SettingControl
            name="weekStart"
            label="Week starts on"
            options={[
              { value: 'mon', label: 'Monday' },
              { value: 'sun', label: 'Sunday' }
            ]}
          />
        </Row>
        <Row label="Focus length" description="Length of one focus session.">
          <SettingControl
            name="focusMinutes"
            label="Focus length"
            options={[
              { value: 15, label: '15 min' },
              { value: 25, label: '25 min' },
              { value: 50, label: '50 min' }
            ]}
          />
        </Row>
        <Row label="Short break" description="A long break is three times as long.">
          <SettingControl
            name="shortBreakMinutes"
            label="Short break"
            options={[
              { value: 5, label: '5 min' },
              { value: 10, label: '10 min' }
            ]}
          />
        </Row>
      </Group>

      <Group title="Data">
        <Row label="Export" description="Save a JSON backup of all tasks, events, notes and settings.">
          <button type="button" className="btn btn-sm w-56" onClick={() => void exportData()}>
            Export backup…
          </button>
        </Row>
        <Row label="Import" description="Replace all data with a backup file. You will be asked to confirm.">
          <button type="button" className="btn btn-sm w-56" onClick={() => void importData()}>
            Import backup…
          </button>
        </Row>
        <Row label="Reset" description="Erase all tasks, events, notes, focus history and settings.">
          <ResetButton />
        </Row>
        <Row label="Data folder" description={info ? info.dataPath : 'Where paperboard.db is stored.'}>
          <button type="button" className="btn btn-sm w-56" onClick={() => void call(() => api.data.openFolder())}>
            Open data folder
          </button>
        </Row>
      </Group>

      <Group title="Keyboard shortcuts">
        <dl className="grid grid-cols-[10rem_1fr] gap-y-0">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="contents">
              <dt className="border-b border-gray-1 py-2.5">
                <kbd className="border-2 border-ink px-1.5 py-0.5 font-mono text-sm">{k}</kbd>
              </dt>
              <dd className="border-b border-gray-1 py-2.5 text-gray-3">{d}</dd>
            </div>
          ))}
        </dl>
      </Group>

      <p className="pb-4 text-center font-sans text-xs text-gray-2">
        Paperboard {info?.version ?? ''} · Press Esc to close settings
      </p>
    </div>
  )
}
