import { useEffect, useRef, useState, type ReactNode } from 'react'
import { htmlLang, LANGUAGE_NAMES, LOCALE_CODES, type MessageKey } from '@shared/i18n'
import { ALL_DAY_ASK, ALL_DAY_REMIND } from '@shared/progress'
import type { AppInfo, LanguageSetting, Settings, Subscription, Typeface, UpdateStatus } from '@shared/types'
import { Segmented, type SegmentOption } from '../components/Controls'
import { useNow } from '../hooks/useNow'
import { useI18n, type I18n } from '../i18n'
import { api, call } from '../lib/api'
import {
  events as eventActions,
  loadAll,
  subscriptions as subActions,
  sync as syncActions,
  updateSettings,
  useData
} from '../store/data'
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
  description: ReactNode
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

const TYPEFACES = [
  ['serif', 'font.serif'],
  ['sans', 'font.sans'],
  ['mono', 'font.mono'],
  ['hand', 'font.hand'],
  ['book', 'font.book'],
  ['typewriter', 'font.typewriter'],
  ['easy', 'font.easy'],
  ['rounded', 'font.rounded']
] as const satisfies readonly (readonly [Typeface, MessageKey])[]

/** Eight typefaces as a grid; each choice is written in its own font. */
function TypefacePicker(): React.JSX.Element {
  const { t } = useI18n()
  const value = useData((s) => s.settings.typeface)
  return (
    <div role="group" aria-label={t('set.typeface')} className="grid w-[28rem] max-w-full grid-cols-4 gap-1.5">
      {TYPEFACES.map(([face, key]) => (
        <button
          key={face}
          type="button"
          aria-pressed={value === face}
          onClick={() => void updateSettings({ typeface: face })}
          className="btn btn-sm min-w-0 px-1.5 text-center leading-tight whitespace-normal"
          style={{ fontFamily: `var(--font-${face})` }}
          data-typeface={face}
        >
          {t(key)}
        </button>
      ))}
    </div>
  )
}

/** Fourteen languages do not fit a segmented control: a list, each name in its own script. */
function LanguageSelect(): React.JSX.Element {
  const { t } = useI18n()
  const value = useData((s) => s.settings.language)
  return (
    <select
      className="field w-48 font-sans text-sm"
      aria-label={t('set.language')}
      value={value}
      onChange={(e) => void updateSettings({ language: e.target.value as LanguageSetting })}
    >
      <option value="system">{t('lang.system')}</option>
      {LOCALE_CODES.map((code) => (
        <option key={code} value={code} lang={htmlLang(code)}>
          {LANGUAGE_NAMES[code]}
        </option>
      ))}
    </select>
  )
}

function ResetButton(): React.JSX.Element {
  const [armed, setArmed] = useState(false)
  const timer = useRef<number | null>(null)
  const { t } = useI18n()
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
      showToast(t('toast.reset'))
    }
  }
  return (
    <button
      type="button"
      className={`btn btn-sm min-w-56 ${armed ? 'btn-primary' : ''}`}
      onClick={() => void click()}
      aria-live="polite"
    >
      {armed ? t('set.resetConfirm') : t('set.resetBtn')}
    </button>
  )
}

/** Shows only the host and the file name: the full address is secret. */
function maskUrl(url: string): string {
  try {
    const u = new URL(url)
    const file = u.pathname.split('/').filter(Boolean).pop() ?? ''
    return `${u.host}/…/${file}`
  } catch {
    return '…'
  }
}

function SubscriptionRow({ sub }: { sub: Subscription }): React.JSX.Element {
  const { t, tn, fmt } = useI18n()
  const now = useNow('minute')
  const [busy, setBusy] = useState(false)
  const [armed, setArmed] = useState(false)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    []
  )
  const status = `${tn('sub.events', sub.event_count)} · ${
    sub.last_sync ? t('sub.synced', { when: fmt.edited(sub.last_sync, now) }) : t('sub.never')
  }`
  return (
    <li
      className="flex min-h-[4.5rem] items-center justify-between gap-6 border-b border-gray-1 py-3"
      data-testid="sub-row"
    >
      <div className="min-w-0">
        <p className="truncate font-semibold">{sub.name}</p>
        <p className="truncate font-sans text-xs text-gray-2">{maskUrl(sub.url)}</p>
        <p className="text-sm text-gray-3" aria-live="polite">
          {busy ? t('sub.syncing') : status}
        </p>
        {sub.last_error && !busy && (
          <p className="text-sm font-semibold underline" role="alert">
            {t('sub.failed', { message: sub.last_error })}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await subActions.sync(sub.id)
            setBusy(false)
          }}
        >
          {t('sub.syncNow')}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${armed ? 'btn-primary' : ''}`}
          onClick={() => {
            if (!armed) {
              setArmed(true)
              timer.current = window.setTimeout(() => setArmed(false), 4000)
              return
            }
            setArmed(false)
            void subActions.remove(sub)
          }}
        >
          {armed ? t('sub.removeConfirm') : t('sub.remove')}
        </button>
      </div>
    </li>
  )
}

/** Sync folder: a folder that OneDrive / Google Drive / Dropbox keeps the same on every computer. */
function SyncGroup(): React.JSX.Element {
  const { t, fmt } = useI18n()
  const st = useData((s) => s.sync)
  const now = useNow('minute')
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    try {
      await fn()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Group title={t('settings.sync')}>
      <Row
        label={t('set.syncFolder')}
        description={
          st.folder ? (
            <span className="flex flex-col">
              <span className="break-all font-sans text-xs" data-testid="sync-folder">
                {st.folder}
              </span>
              <span role="status" className={st.last_error ? 'font-semibold text-ink' : ''}>
                {st.last_error
                  ? t('sync.error', { message: st.last_error })
                  : st.last_sync
                    ? t('sync.last', { when: fmt.edited(st.last_sync, now) })
                    : t('sync.never')}
              </span>
              {st.last_conflict && <span className="break-all">{t('sync.conflict', { file: st.last_conflict })}</span>}
            </span>
          ) : (
            t('set.syncFolderDesc')
          )
        }
      >
        <div className="flex flex-col items-end gap-2">
          <button
            type="button"
            className="btn btn-sm min-w-56"
            disabled={busy}
            onClick={() => void run(syncActions.choose)}
          >
            {st.folder ? t('sync.change') : t('sync.choose')}
          </button>
          {st.folder && (
            <span className="flex gap-2">
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void run(syncActions.now)}>
                {t('sub.syncNow')}
              </button>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void run(syncActions.stop)}>
                {t('sync.stop')}
              </button>
            </span>
          )}
        </div>
      </Row>
      <p className="py-3 text-sm text-gray-3">{t('sync.how')}</p>
    </Group>
  )
}

function GoogleCalendarGroup(): React.JSX.Element {
  const { t } = useI18n()
  const subs = useData((s) => s.subscriptions)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const [syncingAll, setSyncingAll] = useState(false)

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!url.trim() || adding) return
    setAdding(true)
    const ok = await subActions.add(name.trim(), url.trim())
    setAdding(false)
    if (ok) {
      setName('')
      setUrl('')
    }
  }

  return (
    <Group title={t('settings.subscriptions')}>
      <div className="flex flex-col gap-2 border-b border-gray-1 py-3 text-sm text-gray-3">
        <p>{t('sub.intro')}</p>
        <p>{t('sub.howTo')}</p>
        <p>{t('sub.privacy')}</p>
      </div>

      {subs.length === 0 ? (
        <p className="border-b border-gray-1 py-3 text-gray-3">{t('sub.none')}</p>
      ) : (
        <ul>
          {subs.map((s) => (
            <SubscriptionRow key={s.id} sub={s} />
          ))}
        </ul>
      )}

      <form className="flex flex-col gap-2 border-b border-gray-1 py-4" onSubmit={(e) => void submit(e)}>
        <div className="flex gap-2">
          <input
            className="field w-44 font-sans text-sm"
            aria-label={t('sub.name')}
            placeholder={t('sub.namePlaceholder')}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            type="url"
            className="field min-w-0 flex-1 font-sans text-sm"
            aria-label={t('sub.url')}
            placeholder={t('sub.urlPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2">
          {subs.length > 1 && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={syncingAll}
              onClick={async () => {
                setSyncingAll(true)
                await subActions.sync(null)
                setSyncingAll(false)
              }}
            >
              {syncingAll ? t('sub.syncing') : t('sub.syncAll')}
            </button>
          )}
          <button type="submit" className="btn btn-sm btn-primary min-w-44" disabled={!url.trim() || adding}>
            {adding ? t('sub.adding') : t('sub.add')}
          </button>
        </div>
      </form>
    </Group>
  )
}

function updateText(i: I18n, s: UpdateStatus): string {
  switch (s.state) {
    case 'disabled':
      return i.t('update.disabled')
    case 'idle':
      return i.t('update.idle')
    case 'checking':
      return i.t('update.checking')
    case 'available':
      return i.t('update.available', { version: s.version ?? '' })
    case 'not-available':
      return i.t('update.notAvailable')
    case 'downloading':
      return i.t('update.downloading', { percent: s.percent ?? 0 })
    case 'downloaded':
      return i.t('update.downloaded', { version: s.version ?? '' })
    case 'error':
      return i.t('update.error', { message: s.message ?? '' })
  }
}

function UpdatesGroup(): React.JSX.Element {
  const i = useI18n()
  const { t } = i
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' })
  useEffect(() => {
    void call(() => api.update.status()).then((s) => s && setStatus(s))
    return api.on('update:status', setStatus)
  }, [])
  const disabled = status.state === 'disabled'
  const busy = status.state === 'checking' || status.state === 'downloading'
  return (
    <Group title={t('settings.updates')}>
      <Row label={t('set.autoUpdate')} description={t('set.autoUpdateDesc')}>
        <SettingControl
          name="autoUpdate"
          label={t('set.autoUpdate')}
          options={[
            { value: true, label: t('common.on') },
            { value: false, label: t('common.off') }
          ]}
        />
      </Row>
      <Row label={t('settings.updates')} description={<span aria-live="polite">{updateText(i, status)}</span>}>
        {status.state === 'downloaded' ? (
          <button type="button" className="btn btn-sm btn-primary min-w-56" onClick={() => void api.update.install()}>
            {t('set.restartUpdate')}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-sm min-w-56"
            disabled={disabled || busy}
            onClick={() => void call(() => api.update.check()).then((s) => s && setStatus(s))}
          >
            {t('set.checkNow')}
          </button>
        )}
      </Row>
    </Group>
  )
}

export function SettingsPage(): React.JSX.Element {
  const fullscreen = useData((s) => s.fullscreen)
  const miniOpen = useData((s) => s.miniOpen)
  const hour12 = useData((s) => s.settings.hour12)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const i = useI18n()
  const { t, fmt } = i

  useEffect(() => {
    void call(() => api.app.info()).then((x) => x && setInfo(x))
  }, [])

  const exportData = async (): Promise<void> => {
    const res = await call(() => api.data.export())
    if (res && !res.canceled && res.path) showToast(t('toast.backupSaved', { path: res.path }))
  }

  const importData = async (): Promise<void> => {
    const res = await call(() => api.data.import(), { save: true })
    if (res && !res.canceled && res.counts) {
      await loadAll()
      showToast(t('toast.imported', { ...res.counts }))
    }
  }

  const onOff = [
    { value: true, label: t('common.on') },
    { value: false, label: t('common.off') }
  ] as const

  const shortcuts: [string, string][] = [
    ['1 – 7', t('shortcut.pages')],
    [',', t('shortcut.settings')],
    ['Esc', t('shortcut.closeSettings')],
    ['N', t('shortcut.newTask')],
    ['M', t('shortcut.mini')],
    ['Ctrl/⌘ + Shift + Space', t('shortcut.quickAdd')],
    ['Space', t('shortcut.space')],
    ['Ctrl/⌘ + F', t('shortcut.search')],
    ['Enter / Esc', t('shortcut.edit')],
    ['← / →', t('shortcut.readerPages')],
    ['+ / − / 0', t('shortcut.readerZoom')],
    ['V / H / P / T / E', t('shortcut.readerTools')]
  ]

  return (
    <div className="mx-auto max-w-4xl px-10 py-8" data-testid="settings-page">
      <Group title={t('settings.display')}>
        <Row label={t('set.theme')} description={t('set.themeDesc')}>
          <SettingControl
            name="theme"
            label={t('set.theme')}
            options={[
              { value: 'system', label: t('theme.system') },
              { value: 'paper', label: t('theme.paper') },
              { value: 'night', label: t('theme.night') }
            ]}
          />
        </Row>
        <Row label={t('set.language')} description={t('set.languageDesc')}>
          <LanguageSelect />
        </Row>
        <Row label={t('set.typeface')} description={t('set.typefaceDesc')}>
          <TypefacePicker />
        </Row>
        <Row label={t('set.textSize')} description={t('set.textSizeDesc')}>
          <SettingControl
            name="textSize"
            label={t('set.textSize')}
            options={[
              { value: 's', label: 'S' },
              { value: 'm', label: 'M' },
              { value: 'l', label: 'L' }
            ]}
          />
        </Row>
        <Row label={t('set.grain')} description={t('set.grainDesc')}>
          <SettingControl name="grain" label={t('set.grain')} options={onOff} />
        </Row>
        <Row label={t('set.fullscreen')} description={t('set.fullscreenDesc')}>
          <Segmented
            label={t('set.fullscreen')}
            value={fullscreen}
            options={onOff}
            size="sm"
            onChange={(on) => void call(() => api.window.setFullScreen(on))}
          />
        </Row>
        <Row label={t('set.mini')} description={t('set.miniDesc')}>
          <button
            type="button"
            className="btn btn-sm min-w-56"
            aria-pressed={miniOpen}
            onClick={() => void call(() => api.mini.toggle())}
          >
            {miniOpen ? t('set.miniClose') : t('set.miniOpen')}
          </button>
        </Row>
      </Group>

      <Group title={t('settings.refresh')}>
        <Row label={t('set.pageTurn')} description={t('set.pageTurnDesc')}>
          <SettingControl
            name="pageTurn"
            label={t('set.pageTurn')}
            options={[
              { value: 'full', label: t('turn.full') },
              { value: 'partial', label: t('turn.partial') },
              { value: 'instant', label: t('turn.instant') }
            ]}
          />
        </Row>
      </Group>

      <Group title={t('settings.clock')}>
        <Row label={t('set.clockFace')} description={t('set.clockFaceDesc')}>
          <SettingControl
            name="clockFace"
            label={t('set.clockFace')}
            options={[
              { value: 'classic', label: t('face.classic') },
              { value: 'roman', label: t('face.roman') },
              { value: 'minimal', label: t('face.minimal') }
            ]}
          />
        </Row>
        <Row label={t('set.timeFormat')} description={t('set.timeFormatDesc')}>
          <SettingControl
            name="hour12"
            label={t('set.timeFormat')}
            options={[
              { value: false, label: t('format.24') },
              { value: true, label: t('format.12') }
            ]}
          />
        </Row>
        <Row label={t('set.secondHand')} description={t('set.secondHandDesc')}>
          <SettingControl name="secondHand" label={t('set.secondHand')} options={onOff} />
        </Row>
      </Group>

      <Group title={t('settings.calFocus')}>
        <Row label={t('set.weekStart')} description={t('set.weekStartDesc')}>
          <SettingControl
            name="weekStart"
            label={t('set.weekStart')}
            options={[
              { value: 'mon', label: fmt.weekdayName('MO', 'long') },
              { value: 'sun', label: fmt.weekdayName('SU', 'long') }
            ]}
          />
        </Row>
        <Row label={t('set.focusLength')} description={t('set.focusLengthDesc')}>
          <SettingControl
            name="focusMinutes"
            label={t('set.focusLength')}
            options={([15, 25, 50] as const).map((m) => ({ value: m, label: t('set.minutes', { count: m }) }))}
          />
        </Row>
        <Row label={t('set.shortBreak')} description={t('set.shortBreakDesc')}>
          <SettingControl
            name="shortBreakMinutes"
            label={t('set.shortBreak')}
            options={([5, 10] as const).map((m) => ({ value: m, label: t('set.minutes', { count: m }) }))}
          />
        </Row>
      </Group>

      <Group title={t('settings.notifications')}>
        <Row label={t('set.reminder')} description={t('set.reminderDesc', { time: fmt.time(ALL_DAY_REMIND, hour12) })}>
          <SettingControl
            name="eventReminder"
            label={t('set.reminder')}
            options={[
              { value: 'off', label: t('common.off') },
              { value: 0, label: t('reminder.atStart') },
              ...([5, 10, 15, 30] as const).map((m) => ({ value: m, label: t('set.minutes', { count: m }) }))
            ]}
          />
        </Row>
        <Row label={t('set.askDone')} description={t('set.askDoneDesc', { time: fmt.time(ALL_DAY_ASK, hour12) })}>
          <SettingControl
            name="eventCheckin"
            label={t('set.askDone')}
            options={[
              { value: true, label: t('common.on') },
              { value: false, label: t('common.off') }
            ]}
          />
        </Row>
      </Group>

      <Group title={t('settings.apps')}>
        <Row label={t('set.quickAdd')} description={t('set.quickAddDesc')}>
          <SettingControl
            name="quickAdd"
            label={t('set.quickAdd')}
            options={[
              { value: true, label: t('common.on') },
              { value: false, label: t('common.off') }
            ]}
          />
        </Row>
        <Row label={t('set.weeklyReview')} description={t('set.weeklyReviewDesc', { time: fmt.time('18:00', hour12) })}>
          <SettingControl
            name="weeklyReview"
            label={t('set.weeklyReview')}
            options={[
              { value: true, label: t('common.on') },
              { value: false, label: t('common.off') }
            ]}
          />
        </Row>
        <Row label={t('set.currency')} description={t('set.currencyDesc')}>
          <SettingControl
            name="currency"
            label={t('set.currency')}
            options={(['INR', 'USD', 'EUR', 'GBP'] as const).map((c) => ({
              value: c,
              label: `${fmt.currencySymbol(c)} ${c}`
            }))}
          />
        </Row>
      </Group>

      <SyncGroup />

      <GoogleCalendarGroup />

      <Group title={t('settings.calendarData')}>
        <Row label={t('set.icsImport')} description={t('set.icsImportDesc')}>
          <button type="button" className="btn btn-sm min-w-56" onClick={() => void eventActions.importIcs()}>
            {t('set.icsImportBtn')}
          </button>
        </Row>
        <Row label={t('set.icsExport')} description={t('set.icsExportDesc')}>
          <button type="button" className="btn btn-sm min-w-56" onClick={() => void eventActions.exportIcs()}>
            {t('set.icsExportBtn')}
          </button>
        </Row>
      </Group>

      <Group title={t('settings.data')}>
        <Row label={t('set.export')} description={t('set.exportDesc')}>
          <button type="button" className="btn btn-sm min-w-56" onClick={() => void exportData()}>
            {t('set.exportBtn')}
          </button>
        </Row>
        <Row label={t('set.import')} description={t('set.importDesc')}>
          <button type="button" className="btn btn-sm min-w-56" onClick={() => void importData()}>
            {t('set.importBtn')}
          </button>
        </Row>
        <Row label={t('set.reset')} description={t('set.resetDesc')}>
          <ResetButton />
        </Row>
        <Row label={t('set.folder')} description={info ? info.dataPath : t('set.folderDesc')}>
          <button type="button" className="btn btn-sm min-w-56" onClick={() => void call(() => api.data.openFolder())}>
            {t('set.folderBtn')}
          </button>
        </Row>
      </Group>

      <UpdatesGroup />

      <Group title={t('settings.shortcuts')}>
        <dl className="grid grid-cols-[14rem_1fr] gap-y-0">
          {shortcuts.map(([k, d]) => (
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
        {t('settings.footer', { version: info?.version ?? '' })}
      </p>
    </div>
  )
}
