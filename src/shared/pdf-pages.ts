import type { MarkPoint, MarkRect } from './types'

/** A rectangle on screen, as DOMRect gives it (kept apart from the DOM so tests run in Node). */
export interface ScreenRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

/** CSS pixels per PDF point at 100 % zoom (a PDF point is 1/72 inch, a CSS pixel 1/96). */
export const CSS_PER_POINT = 96 / 72

/** Zoom steps, in percent. */
export const ZOOM_STEPS = [50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400] as const
export const MIN_ZOOM = ZOOM_STEPS[0]
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1]

export function zoomIn(pct: number): number {
  return ZOOM_STEPS.find((z) => z > pct + 0.5) ?? MAX_ZOOM
}

export function zoomOut(pct: number): number {
  return [...ZOOM_STEPS].reverse().find((z) => z < pct - 0.5) ?? MIN_ZOOM
}

/* ---------- spreads: two pages side by side, like an open book ---------- */

/** The first page of the spread that shows `page`. The cover (page 1) is alone, then 2–3, 4–5… */
export function spreadStart(page: number): number {
  return page <= 1 ? 1 : page % 2 === 0 ? page : page - 1
}

/** The pages shown at `page`: one, or a spread of up to two. */
export function visiblePages(page: number, count: number, spread: boolean): number[] {
  if (count <= 0) return []
  const p = Math.min(Math.max(1, page), count)
  if (!spread) return [p]
  const start = spreadStart(p)
  return start === 1 || start + 1 > count ? [start] : [start, start + 1]
}

/** The page shown after turning forward (`dir` 1) or back (-1), or null at either end. */
export function turnPage(page: number, count: number, spread: boolean, dir: 1 | -1): number | null {
  const shown = visiblePages(page, count, spread)
  if (shown.length === 0) return null
  const next = dir === 1 ? shown[shown.length - 1]! + 1 : shown[0]! - 1
  if (next < 1 || next > count) return null
  return spread ? spreadStart(next) : next
}

/* ---------- geometry of marks ---------- */

/**
 * Turns the screen rectangles of a text selection into page fractions, merging pieces that sit on
 * one line so a highlight is one band per line.
 */
export function selectionToRects(rects: readonly ScreenRect[], page: ScreenRect): MarkRect[] {
  const inPage = rects
    .map((r) => {
      const x1 = Math.max(r.left, page.left)
      const x2 = Math.min(r.right, page.right)
      const y1 = Math.max(r.top, page.top)
      const y2 = Math.min(r.bottom, page.bottom)
      return { x1, x2, y1, y2 }
    })
    .filter((r) => r.x2 - r.x1 > 0.5 && r.y2 - r.y1 > 0.5)
    .sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1)
  const lines: { x1: number; x2: number; y1: number; y2: number }[] = []
  for (const r of inPage) {
    const last = lines[lines.length - 1]
    const h = Math.min(r.y2 - r.y1, last ? last.y2 - last.y1 : Infinity)
    // Same line: they overlap vertically by more than half the smaller height.
    if (last && Math.min(last.y2, r.y2) - Math.max(last.y1, r.y1) > h / 2) {
      last.x1 = Math.min(last.x1, r.x1)
      last.x2 = Math.max(last.x2, r.x2)
      last.y1 = Math.min(last.y1, r.y1)
      last.y2 = Math.max(last.y2, r.y2)
    } else lines.push({ ...r })
  }
  return lines.map((l) => [
    round((l.x1 - page.left) / page.width),
    round((l.y1 - page.top) / page.height),
    round((l.x2 - l.x1) / page.width),
    round((l.y2 - l.y1) / page.height)
  ])
}

/** A rectangle dragged out on the page (for pages without text, such as scans), as page fractions. */
export function dragRect(a: MarkPoint, b: MarkPoint): MarkRect {
  const x = Math.min(a[0], b[0])
  const y = Math.min(a[1], b[1])
  return [round(x), round(y), round(Math.abs(a[0] - b[0])), round(Math.abs(a[1] - b[1]))]
}

/** Drops points of a drawing that are closer than `min` (page fractions) to the last kept one. */
export function simplifyStroke(points: readonly MarkPoint[], min = 0.002): MarkPoint[] {
  const out: MarkPoint[] = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= min) out.push([round(p[0]), round(p[1])])
  }
  const end = points[points.length - 1]
  const lastKept = out[out.length - 1]
  if (end && lastKept && (end[0] !== lastKept[0] || end[1] !== lastKept[1]) && out.length > 1)
    out.push([round(end[0]), round(end[1])])
  return out
}

/** Distance from point p to the segment a–b, in the same units. */
function segmentDistance(p: MarkPoint, a: MarkPoint, b: MarkPoint): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = dx * dx + dy * dy
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/**
 * True if point p (page fractions) touches a drawing. `aspect` is page height / width, so the
 * distance is measured the same way across and down the page.
 */
export function hitsStroke(p: MarkPoint, points: readonly MarkPoint[], tolerance: number, aspect: number): boolean {
  const s = (q: MarkPoint): MarkPoint => [q[0], q[1] * aspect]
  for (let i = 1; i < points.length; i++) {
    if (segmentDistance(s(p), s(points[i - 1]!), s(points[i]!)) <= tolerance) return true
  }
  return false
}

export function hitsRects(p: MarkPoint, rects: readonly MarkRect[], pad = 0): boolean {
  return rects.some(([x, y, w, h]) => p[0] >= x - pad && p[0] <= x + w + pad && p[1] >= y - pad && p[1] <= y + h + pad)
}

const round = (n: number): number => Math.round(n * 100_000) / 100_000
