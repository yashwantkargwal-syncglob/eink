import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import type { Book, BookMark, MarkPoint, MarkShape, PdfReadResult } from '@shared/types'
import { EmptyState } from '../components/Controls'
import {
  ArrowBackIcon,
  ChevronLeft,
  ChevronRight,
  CursorIcon,
  EraserIcon,
  FitPageIcon,
  HighlighterIcon,
  ListIcon,
  MinusIcon,
  NoteIcon,
  PenIcon,
  PlusIcon,
  SpreadIcon,
  TrashIcon
} from '../components/Icons'
import { useI18n } from '../i18n'
import { api, call } from '../lib/api'
import {
  CSS_PER_POINT,
  dragRect,
  hitsRects,
  hitsStroke,
  loadPdfJs,
  openPdfDocument,
  selectionToRects,
  simplifyStroke,
  turnPage,
  visiblePages,
  zoomIn,
  zoomOut
} from '../lib/pdf'
import { books as bookActions, updateSettings, useData } from '../store/data'
import { navigate, refresh, showToast, useUi } from '../store/ui'

type Tool = 'select' | 'highlight' | 'pen' | 'note' | 'eraser'

const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'highlight', p: 'pen', t: 'note', e: 'eraser' }

/** Space around the pages inside the reading area, in CSS pixels. */
const PAD = 16

type Load =
  | { status: 'loading' }
  | { status: 'error'; reason: Exclude<PdfReadResult, { ok: true }>['reason'] | 'password'; name: string | null }
  | { status: 'ready'; doc: PDFDocumentProxy }

export function ReaderPage(): React.JSX.Element {
  const bookId = useUi((s) => s.readerBookId)
  const book = useData((s) => s.books.find((b) => b.id === bookId))
  const { t } = useI18n()
  const pageTurn = useData((s) => s.settings.pageTurn)
  if (!book) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-10 py-10" data-testid="reader-page">
        <EmptyState title={t('reader.noBook')} />
        <button type="button" className="btn w-fit" onClick={() => navigate('reading', pageTurn)}>
          {t('reader.back')}
        </button>
      </div>
    )
  }
  return <Reader key={`${book.id}:${book.file_path ?? ''}`} book={book} />
}

function Reader({ book }: { book: Book }): React.JSX.Element {
  const { t, tn } = useI18n()
  const pageTurn = useData((s) => s.settings.pageTurn)
  const spread = useData((s) => s.settings.pdfSpread)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [marks, setMarks] = useState<BookMark[]>([])
  const [page, setPage] = useState(book.status === 'done' ? 1 : Math.max(1, book.current_page))
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [tool, setTool] = useState<Tool>('select')
  const [panel, setPanel] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [sizes, setSizes] = useState<Map<number, { w: number; h: number }>>(new Map())
  const [area, setArea] = useState({ w: 0, h: 0 })
  const scroller = useRef<HTMLDivElement>(null)

  /* ----- open the file ----- */
  useEffect(() => {
    let alive = true
    let doc: PDFDocumentProxy | null = null
    void (async () => {
      const res = await call(() => api.books.readPdf(book.id))
      if (!alive) return
      if (!res) return setLoad({ status: 'error', reason: 'unreadable', name: null })
      if (!res.ok) return setLoad({ status: 'error', reason: res.reason, name: res.name })
      try {
        doc = await openPdfDocument(res.data)
        if (!alive) return void doc.loadingTask.destroy()
        setLoad({ status: 'ready', doc })
      } catch (err) {
        if (!alive) return
        const password = err instanceof Error && err.name === 'PasswordException'
        setLoad({ status: 'error', reason: password ? 'password' : 'unreadable', name: res.name })
      }
    })()
    void call(() => api.marks.list(book.id)).then((list) => alive && list && setMarks(list))
    return () => {
      alive = false
      void doc?.loadingTask.destroy()
    }
  }, [book.id])

  const doc = load.status === 'ready' ? load.doc : null
  const count = doc?.numPages ?? 0
  const shown = useMemo(() => visiblePages(page, count, spread), [page, count, spread])

  /* ----- keep the book's page count and the page reached ----- */
  useEffect(() => {
    if (count > 0 && book.total_pages !== count) void bookActions.update(book.id, { total_pages: count })
    // Only once the document is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])

  useEffect(() => {
    if (count > 0 && page > count) setPage(count)
  }, [count, page])

  // The page reached is saved shortly after turning, and at once when the reader closes.
  // A book that was already finished when opened can be looked through without changing it.
  const browsingFinished = useRef(book.status === 'done')
  const reached = count > 0 ? (shown[shown.length - 1] ?? null) : null
  const savedPage = useRef(book.current_page)
  const pendingPage = useRef<number | null>(null)
  useEffect(() => {
    pendingPage.current = null
    if (reached === null || browsingFinished.current || reached === savedPage.current) return
    pendingPage.current = reached
    const timer = window.setTimeout(() => {
      pendingPage.current = null
      savedPage.current = reached
      void bookActions.setPage(book.id, reached)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [reached, book.id])
  useEffect(
    () => () => {
      const p = pendingPage.current
      if (p !== null && p !== savedPage.current) void bookActions.setPage(book.id, p)
    },
    [book.id]
  )

  /* ----- page sizes (in PDF points) for fitting the page to the window ----- */
  useEffect(() => {
    if (!doc) return
    let alive = true
    void Promise.all(
      shown.map(async (n) => {
        const p = await doc.getPage(n)
        const vp = p.getViewport({ scale: 1 })
        return [n, { w: vp.width, h: vp.height }] as const
      })
    ).then((list) => {
      if (!alive) return
      setSizes((prev) => {
        if (list.every(([n, s]) => prev.get(n)?.w === s.w && prev.get(n)?.h === s.h)) return prev
        const next = new Map(prev)
        for (const [n, s] of list) next.set(n, s)
        return next
      })
    })
    return () => {
      alive = false
    }
  }, [doc, shown])

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = (): void => setArea({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [load.status])

  const fitScale = useMemo(() => {
    const dims = shown.map((n) => sizes.get(n))
    if (dims.some((d) => !d) || area.w === 0) return null
    const totalW = dims.reduce((s, d) => s + d!.w, 0)
    const maxH = Math.max(...dims.map((d) => d!.h))
    return Math.max(0.1, Math.min((area.w - PAD * 2) / totalW, (area.h - PAD * 2) / maxH))
  }, [shown, sizes, area])

  const scale = zoom === 'fit' ? fitScale : (zoom / 100) * CSS_PER_POINT
  const zoomPct = scale === null ? 100 : Math.round((scale / CSS_PER_POINT) * 100)

  /* ----- turning pages ----- */
  const goTo = useCallback(
    (next: number | null) => {
      if (next === null || count === 0) return
      const p = Math.min(Math.max(1, next), count)
      if (visiblePages(p, count, spread)[0] === shown[0]) return
      setEditing(null)
      // A page turn is a small in-page change: at most the partial refresh, never the full flash.
      refresh(pageTurn === 'instant' ? 'instant' : 'partial')
      setPage(p)
      scroller.current?.scrollTo({ top: 0, left: 0 })
    },
    [count, spread, shown, pageTurn]
  )
  const turn = useCallback((dir: 1 | -1) => goTo(turnPage(page, count, spread, dir)), [goTo, page, count, spread])

  const setZoomTo = useCallback(
    (next: number | 'fit') => setZoom(next === 'fit' ? 'fit' : Math.min(400, Math.max(50, next))),
    []
  )

  /* ----- marks ----- */
  const createMark = useCallback(
    async (n: number, shape: MarkShape, quote = ''): Promise<BookMark | undefined> => {
      const m = await call(() => api.marks.create({ ...shape, book_id: book.id, page: n, quote }), { save: true })
      if (m) setMarks((list) => [...list, m])
      return m
    },
    [book.id]
  )

  const saveText = useCallback(async (id: number, text: string): Promise<void> => {
    const m = await call(() => api.marks.update(id, { text }), { save: true })
    if (m) setMarks((list) => list.map((x) => (x.id === m.id ? m : x)))
  }, [])

  const removeMark = useCallback(
    async (mark: BookMark, opts: { quiet?: boolean } = {}): Promise<void> => {
      const removed = await call(() => api.marks.remove(mark.id), { save: true })
      if (!removed) return
      setMarks((list) => list.filter((x) => x.id !== mark.id))
      setEditing((e) => (e === mark.id ? null : e))
      if (opts.quiet) return
      showToast(t(`reader.removed.${mark.kind}`), {
        undo: () => {
          void call(() => api.marks.restore([removed]), { save: true }).then((r) => {
            if (r) setMarks((list) => [...list, ...r].sort((a, b) => a.page - b.page || a.id - b.id))
          })
        }
      })
    },
    [t]
  )

  /* ----- keys: pages, zoom, tools (the global shortcuts still work) ----- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape' && editing !== null) {
        e.preventDefault()
        setEditing(null)
        return
      }
      const k = e.key.toLowerCase()
      const handled = (fn: () => void): void => {
        e.preventDefault()
        fn()
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') handled(() => turn(1))
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') handled(() => turn(-1))
      else if (e.key === 'Home') handled(() => goTo(1))
      else if (e.key === 'End') handled(() => goTo(count))
      else if (e.key === '+' || e.key === '=') handled(() => setZoomTo(zoomIn(zoomPct)))
      else if (e.key === '-') handled(() => setZoomTo(zoomOut(zoomPct)))
      else if (e.key === '0') handled(() => setZoomTo('fit'))
      else if (k in TOOL_KEYS) handled(() => setTool(TOOL_KEYS[k]!))
      else if (k === 'b') handled(() => void updateSettings({ pdfSpread: !spread }))
      else if (k === 'l') handled(() => setPanel((x) => !x))
    }
    // Capture, so these run before the app's global shortcuts.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [turn, goTo, count, zoomPct, setZoomTo, spread, editing])

  // Ctrl + mouse wheel zooms.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoomTo(e.deltaY < 0 ? zoomIn(zoomPct) : zoomOut(zoomPct))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomPct, setZoomTo, load.status])

  const tools: { tool: Tool; label: string; key: string; Icon: typeof PenIcon }[] = [
    { tool: 'select', label: t('reader.toolSelect'), key: 'V', Icon: CursorIcon },
    { tool: 'highlight', label: t('reader.toolHighlight'), key: 'H', Icon: HighlighterIcon },
    { tool: 'pen', label: t('reader.toolPen'), key: 'P', Icon: PenIcon },
    { tool: 'note', label: t('reader.toolNote'), key: 'T', Icon: NoteIcon },
    { tool: 'eraser', label: t('reader.toolEraser'), key: 'E', Icon: EraserIcon }
  ]

  const pageLabel =
    shown.length > 1 ? `${shown[0]}–${shown[shown.length - 1]}` : String(shown[0] ?? Math.min(page, count || page))

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="reader-page">
      <div
        className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-ink px-3 py-1.5"
        role="toolbar"
        aria-label={t('reader.toolbar')}
      >
        <button
          type="button"
          className="icon-btn"
          aria-label={t('reader.back')}
          title={`${t('reader.back')} (Esc)`}
          onClick={() => navigate('reading', pageTurn)}
        >
          <ArrowBackIcon size={20} className="rtl:-scale-x-100" />
        </button>

        <div role="group" aria-label={t('reader.tools')} className="flex">
          {tools.map(({ tool: id, label, key, Icon }) => (
            <button
              key={id}
              type="button"
              className="icon-btn"
              aria-pressed={tool === id}
              aria-label={label}
              title={`${label} (${key})`}
              onClick={() => setTool(id)}
            >
              <Icon size={20} />
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1" role="group" aria-label={t('reader.pages')}>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('reader.prevPage')}
            title={`${t('reader.prevPage')} (←)`}
            disabled={count === 0 || shown[0] === 1}
            onClick={() => turn(-1)}
          >
            <ChevronLeft size={20} className="rtl:-scale-x-100" />
          </button>
          <PageBox key={pageLabel} label={pageLabel} count={count} onGo={goTo} />
          <button
            type="button"
            className="icon-btn"
            aria-label={t('reader.nextPage')}
            title={`${t('reader.nextPage')} (→)`}
            disabled={count === 0 || (shown[shown.length - 1] ?? count) >= count}
            onClick={() => turn(1)}
          >
            <ChevronRight size={20} className="rtl:-scale-x-100" />
          </button>
        </div>

        <div className="flex items-center" role="group" aria-label={t('reader.zoom')}>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('reader.zoomOut')}
            title={`${t('reader.zoomOut')} (−)`}
            onClick={() => setZoomTo(zoomOut(zoomPct))}
          >
            <MinusIcon size={20} />
          </button>
          <span className="tnum w-14 text-center font-sans text-sm" data-testid="reader-zoom" aria-live="polite">
            {zoomPct}%
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('reader.zoomIn')}
            title={`${t('reader.zoomIn')} (+)`}
            onClick={() => setZoomTo(zoomIn(zoomPct))}
          >
            <PlusIcon size={20} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={zoom === 'fit'}
            aria-label={t('reader.fit')}
            title={`${t('reader.fit')} (0)`}
            onClick={() => setZoomTo('fit')}
          >
            <FitPageIcon size={20} />
          </button>
        </div>

        <div className="ms-auto flex">
          <button
            type="button"
            className="icon-btn"
            aria-pressed={spread}
            aria-label={t('reader.spread')}
            title={`${t('reader.spread')} (B)`}
            onClick={() => void updateSettings({ pdfSpread: !spread })}
          >
            <SpreadIcon size={20} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={panel}
            aria-label={t('reader.marks')}
            title={`${t('reader.marks')} (L)`}
            onClick={() => setPanel((x) => !x)}
          >
            <ListIcon size={20} />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          ref={scroller}
          className="relative min-w-0 flex-1 overflow-auto bg-gray-1"
          data-testid="reader-area"
          data-tool={tool}
        >
          {load.status === 'loading' && (
            <p className="p-8 text-center font-sans text-sm text-gray-3" aria-live="polite">
              {t('reader.loading')}
            </p>
          )}
          {load.status === 'error' && <LoadError book={book} reason={load.reason} name={load.name} />}
          {doc && scale !== null && (
            <div className="flex min-h-full min-w-fit items-center justify-center" style={{ padding: PAD }}>
              <div className="flex">
                {shown.map((n, i) => (
                  <PdfPageView
                    key={n}
                    doc={doc}
                    pageNumber={n}
                    scale={scale}
                    tool={tool}
                    side={shown.length > 1 ? (i === 0 ? 'left' : 'right') : 'single'}
                    marks={marks.filter((m) => m.page === n)}
                    editing={editing}
                    onEdit={setEditing}
                    onCreate={createMark}
                    onRemove={removeMark}
                    onSaveText={saveText}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
        {panel && (
          <MarksPanel
            marks={marks}
            count={marks.length}
            title={tn('reader.markCount', marks.length)}
            onOpen={(m) => {
              goTo(m.page)
              setEditing(m.id)
            }}
          />
        )}
      </div>
    </div>
  )
}

/** "12 / 240": type a page number and press Enter to go there. */
function PageBox({
  label,
  count,
  onGo
}: {
  label: string
  count: number
  onGo: (n: number) => void
}): React.JSX.Element {
  const { t } = useI18n()
  const [value, setValue] = useState(label)
  return (
    <form
      className="flex items-center gap-1.5 font-sans text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        const n = Math.round(Number(value))
        if (Number.isFinite(n) && n >= 1) onGo(n)
        else setValue(label)
        ;(document.activeElement as HTMLElement | null)?.blur()
      }}
    >
      <input
        className="field tnum h-9 min-h-9 w-16 px-1 text-center"
        value={value}
        inputMode="numeric"
        aria-label={t('reader.pageNumber')}
        data-testid="reader-page-input"
        onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => setValue(label)}
      />
      <span className="tnum text-gray-3" data-testid="reader-page-count">
        / {count || '…'}
      </span>
    </form>
  )
}

function LoadError({ book, reason, name }: { book: Book; reason: string; name: string | null }): React.JSX.Element {
  const { t } = useI18n()
  const pageTurn = useData((s) => s.settings.pageTurn)
  const key =
    reason === 'none'
      ? 'reader.errNone'
      : reason === 'missing'
        ? 'reader.errMissing'
        : reason === 'too-big'
          ? 'reader.errTooBig'
          : reason === 'password'
            ? 'reader.errPassword'
            : 'reader.errUnreadable'
  return (
    <div className="mx-auto flex max-w-lg flex-col items-start gap-4 px-6 py-12" role="alert">
      <p className="text-xl font-semibold">{t(key)}</p>
      {name && <p className="font-sans text-sm break-all text-gray-3">{name}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => void bookActions.openPdf(book.id)}>
          {reason === 'none' ? t('reader.choosePdf') : t('reader.findPdf')}
        </button>
        <button type="button" className="btn" onClick={() => navigate('reading', pageTurn)}>
          {t('reader.back')}
        </button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------
   One page: the rendered page, its selectable text, and the marks on it.
   ------------------------------------------------------------------ */

interface PageProps {
  doc: PDFDocumentProxy
  pageNumber: number
  scale: number
  tool: Tool
  side: 'single' | 'left' | 'right'
  marks: BookMark[]
  editing: number | null
  onEdit: (id: number | null) => void
  onCreate: (page: number, shape: MarkShape, quote?: string) => Promise<BookMark | undefined>
  onRemove: (mark: BookMark, opts?: { quiet?: boolean }) => Promise<void>
  onSaveText: (id: number, text: string) => Promise<void>
}

function PdfPageView(props: PageProps): React.JSX.Element {
  const { doc, pageNumber, scale, tool, side, marks, editing, onEdit, onCreate, onRemove } = props
  const { t } = useI18n()
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const textLayer = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number; factor: number } | null>(null)
  const [stroke, setStroke] = useState<MarkPoint[] | null>(null)
  const [drag, setDrag] = useState<{ from: MarkPoint; to: MarkPoint } | null>(null)
  const dragFrom = useRef<MarkPoint | null>(null)
  /** Set when letting go of the mouse made a highlight, so the click that follows does nothing. */
  const madeHighlight = useRef(false)

  /* Render the page into a canvas off screen, then copy it in one step, so zooming never blanks the page. */
  useEffect(() => {
    let alive = true
    let task: RenderTask | null = null
    let textTask: { cancel(): void } | null = null
    void (async () => {
      const page = await doc.getPage(pageNumber)
      if (!alive) return
      const vp = page.getViewport({ scale })
      const dpr = window.devicePixelRatio || 1
      const off = document.createElement('canvas')
      off.width = Math.max(1, Math.floor(vp.width * dpr))
      off.height = Math.max(1, Math.floor(vp.height * dpr))
      task = page.render({
        canvas: off,
        viewport: vp,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        background: '#ffffff'
      })
      try {
        await task.promise
      } catch {
        return // cancelled by a newer render
      }
      if (!alive || !canvas.current) return
      const c = canvas.current
      c.width = off.width
      c.height = off.height
      c.getContext('2d')?.drawImage(off, 0, 0)
      const unscaled = page.getViewport({ scale: 1 })
      setSize({ w: vp.width, h: vp.height, factor: vp.width / unscaled.width })

      // The text layer: invisible text over the page, so words can be selected and highlighted.
      const layer = textLayer.current
      if (!layer) return
      const { TextLayer } = await loadPdfJs()
      if (!alive) return
      layer.replaceChildren()
      const tl = new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: vp })
      textTask = tl
      await tl.render().catch(() => undefined)
    })()
    return () => {
      alive = false
      task?.cancel()
      textTask?.cancel()
    }
  }, [doc, pageNumber, scale])

  const w = size?.w ?? 0
  const h = size?.h ?? 0

  const pointAt = (e: { clientX: number; clientY: number }): MarkPoint | null => {
    const r = wrap.current?.getBoundingClientRect()
    if (!r || r.width === 0) return null
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }

  /** The mark under a point: notes first, then drawings, then highlights; newest on top. */
  const hit = (p: MarkPoint): BookMark | null => {
    if (w === 0) return null
    const aspect = h / w
    const near = 10 / w
    for (const m of [...marks].reverse()) {
      if (m.kind === 'note' && Math.abs(m.at[0] - p[0]) <= 14 / w && Math.abs(m.at[1] - p[1]) * aspect <= 14 / w)
        return m
    }
    for (const m of [...marks].reverse()) if (m.kind === 'ink' && hitsStroke(p, m.points, near, aspect)) return m
    for (const m of [...marks].reverse()) if (m.kind === 'highlight' && hitsRects(p, m.rects, 2 / w)) return m
    return null
  }

  /* Highlighter: select words (or drag a box on pages without text), then let go. */
  const onMouseDown = (e: React.MouseEvent): void => {
    if (tool !== 'highlight' || e.button !== 0) return
    dragFrom.current = pointAt(e)
  }
  const onMouseMove = (e: React.MouseEvent): void => {
    if (tool !== 'highlight' || !dragFrom.current || e.buttons !== 1) return
    const sel = window.getSelection()
    const to = pointAt(e)
    if (to && (!sel || sel.isCollapsed)) setDrag({ from: dragFrom.current, to })
    else setDrag(null)
  }
  const onMouseUp = (e: React.MouseEvent): void => {
    if (tool !== 'highlight') return
    const from = dragFrom.current
    dragFrom.current = null
    setDrag(null)
    const sel = window.getSelection()
    const box = wrap.current?.getBoundingClientRect()
    if (!box) return
    if (sel && !sel.isCollapsed && sel.rangeCount > 0 && wrap.current?.contains(sel.anchorNode)) {
      const rects = selectionToRects([...sel.getRangeAt(0).getClientRects()], box)
      const quote = sel.toString().replace(/\s+/g, ' ').trim()
      sel.removeAllRanges()
      if (rects.length > 0) {
        madeHighlight.current = true
        void onCreate(pageNumber, { kind: 'highlight', rects }, quote.slice(0, 20_000))
      }
      return
    }
    const to = pointAt(e)
    if (from && to) {
      const r = dragRect(from, to)
      if (r[2] * w > 6 && r[3] * h > 6) {
        madeHighlight.current = true
        void onCreate(pageNumber, { kind: 'highlight', rects: [r] })
      }
    }
  }

  /* Click: open a mark (select tool), or remove it (eraser), or put a note there (note tool). */
  const onClick = (e: React.MouseEvent): void => {
    const p = pointAt(e)
    if (!p) return
    if (madeHighlight.current) {
      madeHighlight.current = false
      return
    }
    if (tool === 'select' || tool === 'highlight') {
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed) return
      const m = hit(p)
      onEdit(m ? m.id : null)
    } else if (tool === 'eraser') {
      const m = hit(p)
      if (m) void onRemove(m)
    } else if (tool === 'note') {
      const existing = hit(p)
      if (existing?.kind === 'note') return onEdit(existing.id)
      void onCreate(pageNumber, { kind: 'note', at: p }).then((m) => m && onEdit(m.id))
    }
  }

  /* Pen: draw with the mouse, a pen or a finger. */
  const onPointerDown = (e: React.PointerEvent): void => {
    if (tool !== 'pen' || e.button !== 0) return
    const p = pointAt(e)
    if (!p) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setStroke([p])
  }
  const onPointerMove = (e: React.PointerEvent): void => {
    if (tool !== 'pen' || !stroke) return
    const p = pointAt(e)
    if (p) setStroke((s) => (s ? [...s, p] : s))
  }
  const onPointerUp = (): void => {
    if (tool !== 'pen' || !stroke) return
    const points = simplifyStroke(stroke)
    setStroke(null)
    if (points.length >= 2) void onCreate(pageNumber, { kind: 'ink', points: points.slice(0, 5000) })
  }

  const inkWidth = Math.max(1.5, 0.0025 * w)
  const path = (pts: readonly MarkPoint[]): string =>
    pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${(x * w).toFixed(1)} ${(y * h).toFixed(1)}`).join(' ')
  const editingMark = marks.find((m) => m.id === editing) ?? null
  // Pen, note and eraser take the whole page; the text stays selectable for the select and highlight tools.
  const capture = tool === 'pen' || tool === 'note' || tool === 'eraser'

  return (
    <div
      ref={wrap}
      className={`pdf-page relative shrink-0 ${side === 'left' ? 'border-e border-gray-2' : ''}`}
      style={
        {
          width: w || undefined,
          height: h || undefined,
          '--total-scale-factor': size?.factor ?? scale,
          '--scale-round-x': '1px',
          '--scale-round-y': '1px'
        } as React.CSSProperties
      }
      data-testid="pdf-page"
      data-page-number={pageNumber}
      data-tool={tool}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onClick={onClick}
    >
      <canvas
        ref={canvas}
        className="pdf-canvas absolute inset-0 block"
        style={{ width: w, height: h }}
        aria-label={t('reader.pageAria', { page: pageNumber })}
        role="img"
      />
      {/* Highlights sit under the text, so the words stay selectable through them. */}
      <svg className="pointer-events-none absolute inset-0" width={w} height={h} aria-hidden="true">
        {marks.map((m) =>
          m.kind === 'highlight'
            ? m.rects.map(([x, y, rw, rh], i) => (
                <rect
                  key={`${m.id}:${i}`}
                  className={`pdf-highlight ${m.id === editing ? 'is-active' : ''}`}
                  x={x * w}
                  y={y * h}
                  width={rw * w}
                  height={rh * h}
                  data-testid={i === 0 ? 'pdf-highlight' : undefined}
                />
              ))
            : null
        )}
        {drag && (
          <rect
            className="pdf-highlight"
            x={Math.min(drag.from[0], drag.to[0]) * w}
            y={Math.min(drag.from[1], drag.to[1]) * h}
            width={Math.abs(drag.from[0] - drag.to[0]) * w}
            height={Math.abs(drag.from[1] - drag.to[1]) * h}
          />
        )}
      </svg>
      <div ref={textLayer} className="textLayer" />
      <svg className="pointer-events-none absolute inset-0" width={w} height={h} aria-hidden="true">
        {marks.map((m) =>
          m.kind === 'ink' ? (
            <path
              key={m.id}
              d={path(m.points)}
              className={`pdf-ink ${m.id === editing ? 'is-active' : ''}`}
              strokeWidth={m.id === editing ? inkWidth * 2 : inkWidth}
              data-testid="pdf-ink"
            />
          ) : null
        )}
        {stroke && <path d={path(stroke)} className="pdf-ink" strokeWidth={inkWidth} />}
        {/* A small square marks a highlight or drawing that has a comment. */}
        {marks.map((m) => {
          if (!m.text || m.kind === 'note') return null
          const [x, y] = m.kind === 'highlight' ? [m.rects[0]![0], m.rects[0]![1]] : m.points[0]!
          return <rect key={`c${m.id}`} x={x * w - 4} y={y * h - 4} width={8} height={8} className="pdf-comment-dot" />
        })}
      </svg>
      {capture && (
        <div
          className={`absolute inset-0 ${tool === 'pen' ? 'cursor-crosshair' : tool === 'eraser' ? 'pdf-eraser-cursor' : 'cursor-copy'}`}
          style={{ touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setStroke(null)}
          data-testid="pdf-capture"
        />
      )}
      {marks.map((m) =>
        m.kind === 'note' ? (
          <button
            key={m.id}
            type="button"
            className={`pdf-note absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center border-2 border-ink ${
              m.id === editing ? 'bg-ink text-paper' : 'bg-paper text-ink'
            }`}
            style={{ left: m.at[0] * w, top: m.at[1] * h }}
            aria-label={m.text ? t('reader.noteAria', { text: m.text.slice(0, 80) }) : t('reader.emptyNote')}
            title={m.text.slice(0, 200)}
            data-testid="pdf-note"
            onClick={(e) => {
              e.stopPropagation()
              if (tool === 'eraser') void onRemove(m)
              else onEdit(m.id === editing ? null : m.id)
            }}
          >
            <NoteIcon size={16} />
          </button>
        ) : null
      )}
      {editingMark && w > 0 && (
        <MarkEditor
          key={editingMark.id}
          mark={editingMark}
          pageW={w}
          pageH={h}
          onClose={() => onEdit(null)}
          onRemove={onRemove}
          onSaveText={props.onSaveText}
        />
      )}
    </div>
  )
}

/** The little box for a mark: write a note or a comment, or delete the mark. */
function MarkEditor({
  mark,
  pageW,
  pageH,
  onClose,
  onRemove,
  onSaveText
}: {
  mark: BookMark
  pageW: number
  pageH: number
  onClose: () => void
  onRemove: (mark: BookMark, opts?: { quiet?: boolean }) => Promise<void>
  onSaveText: (id: number, text: string) => Promise<void>
}): React.JSX.Element {
  const { t } = useI18n()
  const [text, setText] = useState(mark.text)
  const saved = useRef(mark.text)
  /** What is in the box now, for saving when it closes. */
  const latest = useRef(mark.text)
  const timer = useRef<number | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  const flush = useCallback(
    (value: string) => {
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = null
      if (value !== saved.current) {
        saved.current = value
        void onSaveText(mark.id, value)
      }
    },
    [mark.id, onSaveText]
  )

  const open = useRef(false)
  useEffect(() => {
    open.current = true
    if (mark.kind === 'note' && !mark.text) area.current?.focus()
    // On close: save what was typed; a note left empty is removed. Checked a moment later, because
    // React's development mode unmounts and mounts again once, which is not a real close.
    return () => {
      open.current = false
      const value = latest.current
      window.setTimeout(() => {
        if (open.current) return
        if (mark.kind === 'note' && !value.trim()) void onRemove(mark, { quiet: true })
        else flush(value)
      }, 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [ax, ay] =
    mark.kind === 'note'
      ? mark.at
      : mark.kind === 'highlight'
        ? [mark.rects[0]![0], mark.rects[mark.rects.length - 1]![1] + mark.rects[mark.rects.length - 1]![3]]
        : [Math.min(...mark.points.map((p) => p[0])), Math.max(...mark.points.map((p) => p[1]))]
  const boxW = 280
  const left = Math.max(4, Math.min(ax * pageW, pageW - boxW - 4))
  const top = Math.min(ay * pageH + 16, Math.max(4, pageH - 220))
  const kindLabel = t(`reader.kind.${mark.kind}`)

  return (
    <div
      className="absolute z-20 flex flex-col gap-2 border-2 border-ink bg-paper p-3 text-ink"
      style={{ left, top, width: boxW }}
      role="dialog"
      aria-label={kindLabel}
      data-testid="mark-editor"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      <p className="label-caps">{kindLabel}</p>
      {mark.quote && <p className="line-clamp-3 text-sm text-gray-3 italic">“{mark.quote}”</p>}
      <textarea
        ref={area}
        className="field min-h-24 resize-y p-2 text-sm"
        placeholder={mark.kind === 'note' ? t('reader.notePlaceholder') : t('reader.commentPlaceholder')}
        aria-label={mark.kind === 'note' ? t('reader.notePlaceholder') : t('reader.commentPlaceholder')}
        maxLength={20_000}
        value={text}
        onChange={(e) => {
          const value = e.target.value
          latest.current = value
          setText(value)
          if (timer.current !== null) window.clearTimeout(timer.current)
          timer.current = window.setTimeout(() => flush(value), 400)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onClose()
          }
        }}
      />
      <div className="flex justify-between gap-2">
        <button type="button" className="btn btn-sm" onClick={() => void onRemove(mark)}>
          <TrashIcon size={16} />
          {t('common.delete')}
        </button>
        <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
          {t('common.done')}
        </button>
      </div>
    </div>
  )
}

/** Every mark in the book, page by page. Clicking one turns to its page and opens it. */
function MarksPanel({
  marks,
  count,
  title,
  onOpen
}: {
  marks: BookMark[]
  count: number
  title: string
  onOpen: (m: BookMark) => void
}): React.JSX.Element {
  const { t } = useI18n()
  const sorted = [...marks].sort((a, b) => a.page - b.page || a.id - b.id)
  const Icon = { highlight: HighlighterIcon, ink: PenIcon, note: NoteIcon } as const
  return (
    <aside className="flex w-72 shrink-0 flex-col border-s-2 border-ink bg-paper" aria-label={t('reader.marks')}>
      <p className="label-caps border-b-2 border-ink px-4 py-3">{title}</p>
      {count === 0 ? (
        <p className="p-4 text-sm text-gray-3">{t('reader.marksEmpty')}</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto" data-testid="marks-list">
          {sorted.map((m) => {
            const I = Icon[m.kind]
            const snippet = m.text || m.quote || t(`reader.kind.${m.kind}`)
            return (
              <li key={m.id} className="border-b border-gray-1">
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-start gap-3 px-4 py-2.5 text-start hover:bg-gray-1"
                  onClick={() => onOpen(m)}
                >
                  <I size={18} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="label-caps block">{t('reader.pageShort', { page: m.page })}</span>
                    <span className="line-clamp-2 text-sm">{snippet}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}
