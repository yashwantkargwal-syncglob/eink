import { useState } from 'react'
import type { Book, BookStatus } from '@shared/types'
import { AppFrame } from '../components/AppFrame'
import { EmptyState, SectionTitle } from '../components/Controls'
import { BookIcon, PdfIcon, TrashIcon } from '../components/Icons'
import { useToday } from '../hooks/useNow'
import { useI18n } from '../i18n'
import { books as actions, useData } from '../store/data'
import { openReader } from '../store/ui'

/** Adds a PDF from the computer as a book and opens it. */
function OpenPdfButton(): React.JSX.Element {
  const { t } = useI18n()
  const pageTurn = useData((s) => s.settings.pageTurn)
  return (
    <button
      type="button"
      className="btn btn-sm ms-auto"
      data-testid="open-pdf"
      onClick={() =>
        void actions.openPdf(null).then((b) => {
          if (b) openReader(b.id, pageTurn)
        })
      }
    >
      <PdfIcon size={18} />
      {t('reading.openPdf')}
    </button>
  )
}

function AddBook(): React.JSX.Element {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [pages, setPages] = useState('')
  const [status, setStatus] = useState<BookStatus>('reading')
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    const total = Math.max(0, Math.min(100_000, Math.round(Number(pages) || 0)))
    if (await actions.create({ title: text, author: author.trim(), total_pages: total, status })) {
      setTitle('')
      setAuthor('')
      setPages('')
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap gap-2" aria-label={t('reading.add')}>
      <input
        className="field min-w-48 flex-[2] text-lg"
        placeholder={t('reading.titlePlaceholder')}
        aria-label={t('reading.title')}
        maxLength={500}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input
        className="field min-w-36 flex-1"
        placeholder={t('reading.author')}
        aria-label={t('reading.author')}
        maxLength={500}
        value={author}
        onChange={(e) => setAuthor(e.target.value)}
      />
      <input
        type="number"
        min={0}
        max={100000}
        className="field w-28 font-sans text-sm"
        placeholder={t('reading.pages')}
        aria-label={t('reading.pages')}
        value={pages}
        onChange={(e) => setPages(e.target.value)}
      />
      <select
        className="field w-40 font-sans text-sm"
        aria-label={t('reading.listLabel')}
        value={status}
        onChange={(e) => setStatus(e.target.value as BookStatus)}
      >
        <option value="reading">{t('reading.statusReading')}</option>
        <option value="want">{t('reading.statusWant')}</option>
      </select>
      <button type="submit" className="btn btn-primary px-6" disabled={!title.trim()}>
        {t('common.add')}
      </button>
    </form>
  )
}

/** A thin ink bar on a gray track. */
function Meter({ fraction, label }: { fraction: number; label: string }): React.JSX.Element {
  const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100)
  return (
    <div
      className="h-2.5 w-full border border-ink bg-paper"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
    >
      <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
    </div>
  )
}

function PageInput({ book }: { book: Book }): React.JSX.Element {
  const { t } = useI18n()
  const [value, setValue] = useState(String(book.current_page))
  const save = (): void => {
    const n = Math.max(0, Math.min(100_000, Math.round(Number(value) || 0)))
    if (n !== book.current_page) void actions.update(book.id, { current_page: n })
    else setValue(String(book.current_page))
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <label className="font-sans text-sm text-gray-3" htmlFor={`page-${book.id}`}>
        {t('reading.onPage')}
      </label>
      <input
        id={`page-${book.id}`}
        type="number"
        min={0}
        max={book.total_pages || 100000}
        className="field h-9 min-h-9 w-24 font-sans text-sm"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
      />
      <button type="submit" className="btn btn-sm">
        {t('reading.update')}
      </button>
    </form>
  )
}

function BookRow({ book, today }: { book: Book; today: string }): React.JSX.Element {
  const { t, fmt } = useI18n()
  const pageTurn = useData((s) => s.settings.pageTurn)
  const total = book.total_pages
  const fraction = total > 0 ? book.current_page / total : 0
  const left = Math.max(0, total - book.current_page)
  return (
    <li className="flex flex-col gap-2 border-b border-gray-1 py-3" data-testid="book-row">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{book.title}</p>
          {book.author && <p className="truncate text-sm text-gray-3">{book.author}</p>}
          {book.file_path && (
            <p className="flex items-center gap-1 truncate font-sans text-xs text-gray-3" title={book.file_path}>
              <PdfIcon size={14} className="shrink-0" />
              {book.file_path.split(/[\\/]/).pop()}
            </p>
          )}
        </div>
        {book.file_path ? (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            data-testid="read-book"
            onClick={() => openReader(book.id, pageTurn)}
          >
            <BookIcon size={18} />
            {t('reading.read')}
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('reading.linkPdfAria', { title: book.title })}
            title={t('reading.linkPdf')}
            onClick={() =>
              void actions.openPdf(book.id).then((b) => {
                if (b) openReader(b.id, pageTurn)
              })
            }
          >
            <PdfIcon size={18} />
          </button>
        )}
        {book.status === 'want' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void actions.update(book.id, { status: 'reading' })}
          >
            {t('reading.start')}
          </button>
        )}
        {book.status === 'reading' && (
          <button type="button" className="btn btn-sm" onClick={() => void actions.update(book.id, { status: 'done' })}>
            {t('reading.finish')}
          </button>
        )}
        {book.status === 'done' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void actions.update(book.id, { status: 'reading', current_page: 0 })}
          >
            {t('reading.again')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={`${t('common.delete')}: ${book.title}`}
          title={t('common.delete')}
          onClick={() => void actions.remove(book)}
        >
          <TrashIcon size={18} />
        </button>
      </div>
      {book.status === 'reading' && (
        <>
          {total > 0 && <Meter fraction={fraction} label={t('reading.progressAria', { title: book.title })} />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="tnum font-sans text-sm" data-testid="book-progress">
              {total > 0
                ? t('reading.pagesOf', { page: book.current_page, total, pct: Math.round(fraction * 100), left })
                : t('reading.pageNoTotal', { page: book.current_page })}
            </span>
            <PageInput key={book.current_page} book={book} />
          </div>
        </>
      )}
      {book.status === 'done' && book.finished_on && (
        <span className="font-sans text-sm text-gray-3">
          {t('reading.finishedOn', { date: fmt.shortDate(book.finished_on, today) })}
          {total > 0 ? ` · ${t('reading.pagesTotal', { total })}` : ''}
        </span>
      )}
    </li>
  )
}

export function ReadingPage(): React.JSX.Element {
  const { t, tn } = useI18n()
  const today = useToday()
  const all = useData((s) => s.books)
  const groups: { status: BookStatus; title: string }[] = [
    { status: 'reading', title: t('reading.statusReading') },
    { status: 'want', title: t('reading.statusWant') },
    { status: 'done', title: t('reading.statusDone') }
  ]
  const year = today.slice(0, 4)
  const finishedThisYear = all.filter((b) => b.status === 'done' && b.finished_on?.startsWith(year)).length

  return (
    <AppFrame testId="reading-page" aside={<OpenPdfButton />}>
      <AddBook />
      {all.length === 0 ? (
        <EmptyState title={t('reading.emptyTitle')}>{t('reading.emptyHint')}</EmptyState>
      ) : (
        <>
          <p className="font-sans text-sm text-gray-3">{tn('reading.thisYear', finishedThisYear, { year })}</p>
          {groups.map(({ status, title }) => {
            const list = all.filter((b) => b.status === status)
            if (list.length === 0) return null
            return (
              <section key={status}>
                <SectionTitle aside={String(list.length)}>{title}</SectionTitle>
                <ul>
                  {list.map((b) => (
                    <BookRow key={b.id} book={b} today={today} />
                  ))}
                </ul>
              </section>
            )
          })}
        </>
      )}
    </AppFrame>
  )
}
