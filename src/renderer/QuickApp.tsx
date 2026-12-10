import { useEffect, useRef, useState } from 'react'
import { taskTags } from '@shared/tasks'
import { TasksIcon } from './components/Icons'
import { useAppearance } from './hooks/useAppearance'
import { useI18n } from './i18n'
import { api, errorMessage } from './lib/api'
import { loadAll, setSettingsState, useData } from './store/data'

/**
 * The quick "add a task" box (Ctrl+Shift+Space from any app). Enter adds the task and closes the
 * box; Esc closes it. "!" at the end makes it high priority, as a small power-user shortcut.
 */
export function QuickApp(): React.JSX.Element | null {
  const ready = useData((s) => s.ready)
  const settings = useData((s) => s.settings)
  useAppearance(settings)
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = useRef(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void loadAll()
    return api.on('settings:changed', setSettingsState)
  }, [])

  useEffect(() => {
    if (ready && !shown.current) {
      shown.current = true
      requestAnimationFrame(() => {
        void api.app.ready()
        input.current?.focus()
      })
    }
  }, [ready])

  if (!ready) return null

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    let text = title.trim()
    if (!text || busy) return
    const high = /\s*!$/.test(text)
    if (high) text = text.replace(/\s*!$/, '').trim() || text
    setBusy(true)
    try {
      await api.tasks.create({ title: text, priority: high ? 3 : 2 })
      await api.quick.close()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const tags = taskTags(title)

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="no-drag flex h-full items-center gap-3 border-2 border-ink bg-paper px-3 text-ink"
      aria-label={t('quick.title')}
    >
      <TasksIcon size={24} />
      <div className="flex min-w-0 flex-1 flex-col">
        <input
          ref={input}
          className="w-full bg-transparent text-xl outline-none placeholder:text-gray-2"
          placeholder={t('quick.placeholder')}
          aria-label={t('quick.title')}
          maxLength={500}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              void api.quick.close()
            }
          }}
        />
        <span className="truncate font-sans text-xs text-gray-3" role={error ? 'alert' : undefined}>
          {error || (tags.length ? tags.map((x) => `#${x}`).join(' ') : t('quick.hint'))}
        </span>
      </div>
      <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim() || busy}>
        {t('common.add')}
      </button>
    </form>
  )
}
