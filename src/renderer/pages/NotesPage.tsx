import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Note } from '@shared/types'
import { EmptyState } from '../components/Controls'
import { PlusIcon, PushPinIcon, SearchIcon, TrashIcon } from '../components/Icons'
import { useNow } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { notes as actions, useData } from '../store/data'
import { beginSave, endSave } from '../store/ui'

const AUTOSAVE_MS = 350

function firstLine(body: string): string {
  const line = body.split('\n').find((l) => l.trim().length > 0)
  return line?.trim() ?? ''
}

function countWords(s: string): number {
  const m = s.trim().match(/\S+/g)
  return m ? m.length : 0
}

interface EditorProps {
  note: Note
  onDeleted: () => void
  focusTitle: boolean
}

/** Editor for one note. Keyed by note id, so switching notes remounts it with fresh state. */
function NoteEditor({ note, onDeleted, focusTitle }: EditorProps): React.JSX.Element {
  const [title, setTitle] = useState(note.title)
  const [body, setBody] = useState(note.body)
  const pending = useRef<{ title?: string; body?: string }>({})
  const timer = useRef<number | null>(null)
  const saving = useRef(false)
  const now = useNow('minute')
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (focusTitle) titleRef.current?.focus()
  }, [focusTitle])

  const flush = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    const patch = pending.current
    pending.current = {}
    if (saving.current) endSave()
    saving.current = false
    if (patch.title === undefined && patch.body === undefined) return
    void actions.update(note.id, patch)
  }, [note.id])

  const schedule = (patch: { title?: string; body?: string }): void => {
    pending.current = { ...pending.current, ...patch }
    if (!saving.current) {
      saving.current = true
      beginSave() // status bar shows "Saving…" while the debounce is pending
    }
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, AUTOSAVE_MS)
  }

  // Save anything pending when switching notes or leaving the page.
  useEffect(() => flush, [flush])

  const words = useMemo(() => countWords(`${title} ${body}`), [title, body])
  const { t, tn, fmt } = useI18n()

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={t('notes.editorLabel')}>
      <input
        ref={titleRef}
        className="w-full border-b-2 border-ink bg-transparent pb-3 text-3xl font-semibold placeholder:text-gray-2"
        placeholder={t('common.untitled')}
        aria-label={t('notes.titleLabel')}
        maxLength={500}
        value={title}
        onChange={(e) => {
          setTitle(e.target.value)
          schedule({ title: e.target.value })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            document.getElementById('note-body')?.focus()
          }
        }}
      />
      <textarea
        id="note-body"
        className="ruled mt-4 min-h-0 w-full flex-1 resize-none bg-transparent text-[1.0625rem] select-text"
        placeholder={t('notes.bodyPlaceholder')}
        aria-label={t('notes.bodyLabel')}
        spellCheck
        value={body}
        onChange={(e) => {
          setBody(e.target.value)
          schedule({ body: e.target.value })
        }}
      />
      <footer className="mt-3 flex min-h-11 items-center justify-between border-t-2 border-ink pt-3 font-sans text-sm text-gray-3">
        <span className="tnum">
          {tn('notes.words', words)} · {t('notes.edited', { when: fmt.edited(note.updated_at, now) })}
        </span>
        <span className="flex gap-2">
          <button
            type="button"
            className="btn btn-sm"
            aria-pressed={note.pinned}
            onClick={() => void actions.update(note.id, { pinned: !note.pinned })}
            data-testid="note-pin"
          >
            <PushPinIcon size={16} /> {t(note.pinned ? 'notes.unpin' : 'notes.pin')}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={async () => {
              flush()
              const ok = await actions.remove({ ...note, title, body })
              if (ok) onDeleted()
            }}
          >
            <TrashIcon size={16} /> {t('common.delete')}
          </button>
        </span>
      </footer>
    </section>
  )
}

export function NotesPage(): React.JSX.Element {
  const notes = useData((s) => s.notes)
  const [selectedId, setSelectedId] = useState<number | null>(() => notes[0]?.id ?? null)
  const [justCreated, setJustCreated] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const selected = notes.find((n) => n.id === selectedId) ?? null
  const { t } = useI18n()
  const q = query.trim().toLowerCase()
  const shown = useMemo(
    () => (q ? notes.filter((n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)) : notes),
    [notes, q]
  )

  // If the selected note disappears (deleted), fall back to the most recent one.
  useEffect(() => {
    if (selectedId !== null && !notes.some((n) => n.id === selectedId)) setSelectedId(notes[0]?.id ?? null)
    if (selectedId === null && notes.length > 0) setSelectedId(notes[0].id)
  }, [notes, selectedId])

  const create = async (): Promise<void> => {
    setQuery('')
    const n = await actions.create()
    if (n) {
      setJustCreated(n.id)
      setSelectedId(n.id)
    }
  }

  return (
    <div className="mx-auto flex h-full max-w-6xl gap-8 px-10 py-8">
      <aside className="flex w-72 shrink-0 flex-col" aria-label={t('notes.listLabel')}>
        <button type="button" className="btn btn-primary mb-3 w-full" onClick={() => void create()}>
          <PlusIcon size={18} /> {t('notes.new')}
        </button>
        {notes.length > 0 && (
          <label className="relative mb-3 flex items-center">
            <span className="sr-only">{t('notes.searchLabel')}</span>
            <SearchIcon size={18} className="pointer-events-none absolute start-3 text-gray-2" />
            <input
              type="search"
              className="field h-9 min-h-9 w-full ps-9 font-sans text-sm"
              placeholder={t('notes.searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation()
                  setQuery('')
                }
              }}
            />
          </label>
        )}
        {notes.length === 0 ? (
          <p className="text-sm text-gray-3">{t('notes.none')}</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-gray-3" data-testid="notes-no-match">
            {t('notes.noMatch', { query })}
          </p>
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto border-t-2 border-ink">
            {shown.map((n) => {
              const active = n.id === selectedId
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedId(n.id)}
                    className={`block w-full cursor-pointer border-b-2 border-gray-1 px-3 py-2.5 text-start ${
                      active ? 'bg-ink text-paper' : 'hover:bg-gray-1'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      {n.pinned && (
                        <span className="shrink-0" title={t('notes.pinned')}>
                          <PushPinIcon size={14} />
                          <span className="sr-only">{t('notes.pinned')}</span>
                        </span>
                      )}
                      <span className="truncate">{n.title || t('common.untitled')}</span>
                    </span>
                    <span className={`block truncate text-sm ${active ? 'text-gray-1' : 'text-gray-3'}`}>
                      {firstLine(n.body) || t('notes.noText')}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </aside>

      {selected ? (
        <NoteEditor
          key={selected.id}
          note={selected}
          focusTitle={justCreated === selected.id}
          onDeleted={() => setSelectedId(null)}
        />
      ) : (
        <div className="flex flex-1 items-start">
          <div className="w-full">
            <EmptyState title={t('notes.emptyTitle')}>{t('notes.emptyHint')}</EmptyState>
          </div>
        </div>
      )}
    </div>
  )
}
