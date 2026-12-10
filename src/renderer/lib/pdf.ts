import type * as PdfJsModule from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'

type PdfJs = typeof PdfJsModule

let lib: Promise<PdfJs> | null = null

/** Loads PDF.js only when a book is opened, so the app starts as fast as before. */
export function loadPdfJs(): Promise<PdfJs> {
  lib ??= (async () => {
    const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })()
  return lib
}

/** Opens a PDF from its bytes. The files PDF.js needs at run time are bundled under /pdfjs/ (offline). */
export async function openPdfDocument(data: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs()
  const base = new URL('pdfjs/', document.baseURI).href
  return pdfjs.getDocument({
    data,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
    enableXfa: false
  }).promise
}

export * from '@shared/pdf-pages'
