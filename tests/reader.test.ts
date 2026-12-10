import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { runMigrations } from '../src/main/db/migrations'
import { createRepos, type Repos } from '../src/main/db/repos'
import type { ScreenRect } from '@shared/pdf-pages'
import type { MarkPoint } from '@shared/types'
import * as v from '@shared/validate'
import {
  dragRect,
  hitsRects,
  hitsStroke,
  selectionToRects,
  simplifyStroke,
  spreadStart,
  turnPage,
  visiblePages,
  zoomIn,
  zoomOut
} from '@shared/pdf-pages'

// ipc.ts imports Electron; only its file reader is tested here.
vi.mock('electron', () => ({
  app: {},
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  dialog: {},
  ipcMain: { handle: () => undefined },
  shell: {}
}))
const { readBookPdf } = await import('../src/main/ipc')

let db: Database.Database
let repos: Repos

beforeEach(() => {
  db = new Database(':memory:')
  runMigrations(db)
  repos = createRepos(db, () => new Date('2026-12-10T12:00:00'))
})

describe('books with a PDF', () => {
  it('adds a book for a file, links and unlinks a file', () => {
    const b = repos.books.createFromFile('Sea Stories', 'C:\\Books\\Sea Stories.pdf')
    expect(b).toMatchObject({ title: 'Sea Stories', status: 'reading', file_path: 'C:\\Books\\Sea Stories.pdf' })
    const plain = repos.books.create({ title: 'Paper book' })
    expect(plain.file_path).toBeNull()
    expect(repos.books.setFile(plain.id, '/home/me/book.pdf').file_path).toBe('/home/me/book.pdf')
    expect(repos.books.setFile(plain.id, null).file_path).toBeNull()
    expect(() => repos.books.setFile(999, null)).toThrow(/not found/)
  })

  it('keeps the file when the page or status changes', () => {
    const b = repos.books.createFromFile('B', '/x/b.pdf')
    repos.books.update(b.id, { total_pages: 10 })
    expect(repos.books.update(b.id, { current_page: 4 })).toMatchObject({ current_page: 4, file_path: '/x/b.pdf' })
  })
})

describe('marks', () => {
  it('stores highlights, drawings and notes per page', () => {
    const b = repos.books.createFromFile('B', '/x/b.pdf')
    const hl = repos.marks.create({
      book_id: b.id,
      page: 2,
      kind: 'highlight',
      rects: [[0.1, 0.2, 0.5, 0.03]],
      quote: 'The boy came'
    })
    const ink = repos.marks.create({
      book_id: b.id,
      page: 1,
      kind: 'ink',
      points: [
        [0.1, 0.1],
        [0.2, 0.15]
      ]
    })
    const note = repos.marks.create({ book_id: b.id, page: 2, kind: 'note', at: [0.8, 0.1], text: 'Remember' })
    expect(hl).toMatchObject({ kind: 'highlight', rects: [[0.1, 0.2, 0.5, 0.03]], quote: 'The boy came', text: '' })
    expect(repos.marks.list(b.id).map((m) => m.id)).toEqual([ink.id, hl.id, note.id]) // by page
    expect(repos.marks.update(hl.id, { text: 'Lovely line' }).text).toBe('Lovely line')
    const removed = repos.marks.remove(note.id)!
    expect(repos.marks.list(b.id)).toHaveLength(2)
    repos.marks.restore([removed])
    expect(repos.marks.get(note.id)).toEqual(removed)
    expect(() => repos.marks.create({ book_id: 999, page: 1, kind: 'note', at: [0, 0] })).toThrow(/not found/)
  })

  it('deleting a book deletes its marks, and Undo brings both back', () => {
    const b = repos.books.createFromFile('B', '/x/b.pdf')
    repos.marks.create({ book_id: b.id, page: 1, kind: 'note', at: [0.5, 0.5], text: 'x' })
    const bundle = repos.books.remove(b.id)!
    expect(bundle.book.id).toBe(b.id)
    expect(bundle.marks).toHaveLength(1)
    expect(repos.marks.list(b.id)).toEqual([])
    repos.books.restore([bundle])
    expect(repos.books.get(b.id)?.file_path).toBe('/x/b.pdf')
    expect(repos.marks.list(b.id)).toEqual(bundle.marks)
  })

  it('goes into backups (version 6) and comes back', () => {
    const b = repos.books.createFromFile('B', '/x/b.pdf')
    repos.marks.create({ book_id: b.id, page: 3, kind: 'highlight', rects: [[0, 0, 1, 0.1]], quote: 'q', text: 't' })
    const json = JSON.parse(JSON.stringify(repos.data.exportAll())) as unknown
    const other = new Database(':memory:')
    runMigrations(other)
    const r2 = createRepos(other)
    r2.data.importAll(v.backup(json))
    expect(r2.books.list()).toEqual(repos.books.list())
    expect(r2.marks.list(b.id)).toEqual(repos.marks.list(b.id))
    r2.data.clear()
    expect(r2.marks.list(b.id)).toEqual([])
  })
})

describe('validation', () => {
  it('accepts well-formed marks and rejects the rest', () => {
    expect(v.markCreate({ book_id: 1, page: 1, kind: 'note', at: [0.5, 0.25] })).toEqual({
      book_id: 1,
      page: 1,
      kind: 'note',
      at: [0.5, 0.25]
    })
    const bad = [
      { book_id: 1, page: 0, kind: 'note', at: [0, 0] },
      { book_id: 1, page: 1, kind: 'stamp', at: [0, 0] },
      { book_id: 1, page: 1, kind: 'note', at: [5, 0] },
      { book_id: 1, page: 1, kind: 'highlight', rects: [] },
      { book_id: 1, page: 1, kind: 'highlight', rects: [[0, 0, 0, 0.1]] },
      { book_id: 1, page: 1, kind: 'ink', points: [[0, 0]] },
      { book_id: 1, page: 1, kind: 'note', at: [0, 0], file_path: 'C:\\secret.txt' }
    ]
    for (const m of bad) expect(() => v.markCreate(m)).toThrow()
    expect(() => v.markUpdate({ text: 1 })).toThrow()
  })

  it('only lets a backup point a book at a PDF file', () => {
    const book = {
      id: 1,
      title: 'B',
      author: '',
      total_pages: 0,
      current_page: 0,
      status: 'reading',
      finished_on: null,
      created_at: '2026-12-10T10:00:00.000Z',
      updated_at: '2026-12-10T10:00:00.000Z'
    }
    expect(v.book({ ...book, file_path: 'D:\\Books\\b.PDF' }).file_path).toBe('D:\\Books\\b.PDF')
    expect(v.book(book).file_path).toBeNull() // older backups
    expect(() => v.book({ ...book, file_path: 'C:\\Windows\\win.ini' })).toThrow(/PDF/)
    expect(() => v.bookCreate({ title: 'x', file_path: '/x.pdf' })).toThrow() // never from the page
    expect(() => v.bookUpdate({ file_path: '/x.pdf' })).toThrow()
  })
})

describe('reading a PDF from disk', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'pb-pdf-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('reads a PDF, and refuses missing files and files that are not PDFs', async () => {
    const pdf = join(dir, 'ok.pdf')
    writeFileSync(pdf, '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n')
    const res = await readBookPdf(pdf)
    expect(res.ok).toBe(true)
    if (res.ok) expect(Buffer.from(res.data).toString('latin1', 0, 5)).toBe('%PDF-')

    expect(await readBookPdf(null)).toEqual({ ok: false, reason: 'none', name: null })
    expect(await readBookPdf(join(dir, 'gone.pdf'))).toEqual({ ok: false, reason: 'missing', name: 'gone.pdf' })

    const fake = join(dir, 'fake.pdf')
    writeFileSync(fake, 'not a pdf at all')
    expect(await readBookPdf(fake)).toMatchObject({ ok: false, reason: 'unreadable' })

    const notPdfName = join(dir, 'notes.txt')
    writeFileSync(notPdfName, '%PDF-1.4 hidden in a text file')
    expect(await readBookPdf(notPdfName)).toMatchObject({ ok: false, reason: 'unreadable' })
  })
})

describe('pages and spreads', () => {
  it('shows the cover alone, then two pages at a time', () => {
    expect(visiblePages(1, 5, true)).toEqual([1])
    expect(visiblePages(2, 5, true)).toEqual([2, 3])
    expect(visiblePages(3, 5, true)).toEqual([2, 3])
    expect(visiblePages(4, 5, true)).toEqual([4, 5])
    expect(visiblePages(4, 4, true)).toEqual([4])
    expect(visiblePages(9, 5, false)).toEqual([5])
    expect(visiblePages(1, 0, false)).toEqual([])
    expect(spreadStart(7)).toBe(6)
  })

  it('turns one page or one spread at a time, and stops at the ends', () => {
    expect(turnPage(1, 5, false, 1)).toBe(2)
    expect(turnPage(5, 5, false, 1)).toBeNull()
    expect(turnPage(1, 5, false, -1)).toBeNull()
    expect(turnPage(1, 5, true, 1)).toBe(2)
    expect(turnPage(2, 5, true, 1)).toBe(4)
    expect(turnPage(4, 5, true, 1)).toBeNull()
    expect(turnPage(3, 5, true, -1)).toBe(1)
  })

  it('zooms in steps', () => {
    expect(zoomIn(100)).toBe(110)
    expect(zoomIn(51)).toBe(67)
    expect(zoomIn(400)).toBe(400)
    expect(zoomOut(100)).toBe(90)
    expect(zoomOut(50)).toBe(50)
  })
})

describe('mark geometry', () => {
  const page = box(100, 50, 400, 600)

  it('turns a selection into one band per line, in page fractions', () => {
    const rects = selectionToRects(
      [
        box(140, 110, 100, 20),
        box(240, 112, 120, 18), // same line, next word
        box(140, 140, 80, 20), // next line
        box(0, 0, 50, 10) // outside the page
      ],
      page
    )
    expect(rects).toEqual([
      [0.1, 0.1, 0.55, 0.03333],
      [0.1, 0.15, 0.2, 0.03333]
    ])
  })

  it('makes a box from a drag in any direction', () => {
    expect(dragRect([0.5, 0.5], [0.2, 0.1])).toEqual([0.2, 0.1, 0.3, 0.4])
  })

  it('thins out the points of a drawing but keeps its end', () => {
    const pts: MarkPoint[] = [
      [0, 0],
      [0.0005, 0],
      [0.001, 0],
      [0.01, 0],
      [0.0101, 0]
    ]
    expect(simplifyStroke(pts)).toEqual([
      [0, 0],
      [0.01, 0],
      [0.0101, 0]
    ])
  })

  it('finds what is under a click', () => {
    const line: MarkPoint[] = [
      [0.1, 0.5],
      [0.9, 0.5]
    ]
    expect(hitsStroke([0.5, 0.505], line, 0.01, 1.5)).toBe(true)
    expect(hitsStroke([0.5, 0.6], line, 0.01, 1.5)).toBe(false)
    expect(hitsRects([0.3, 0.3], [[0.2, 0.2, 0.2, 0.2]])).toBe(true)
    expect(hitsRects([0.5, 0.5], [[0.2, 0.2, 0.2, 0.2]])).toBe(false)
  })
})

/** Enough of DOMRect for the geometry helpers (tests run in Node). */
function box(x: number, y: number, w: number, h: number): ScreenRect {
  return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }
}
