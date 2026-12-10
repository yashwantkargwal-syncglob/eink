import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@renderer': resolve(__dirname, 'src/renderer')
}

/**
 * Adds a strict Content-Security-Policy to the production HTML only.
 * In dev the Vite client needs inline scripts and a websocket, so no CSP is set there.
 */
function productionCsp(): Plugin {
  const csp = [
    "default-src 'self'",
    // PDF.js compiles WebAssembly image decoders (for some scanned books).
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'"
  ].join('; ')
  return {
    name: 'paperboard-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`)
    }
  }
}

/** Files PDF.js loads at run time: character maps, the standard 14 fonts, image decoders and a colour profile. */
const PDFJS_DIR = resolve(__dirname, 'node_modules/pdfjs-dist')
const PDFJS_ASSETS: { dir: string; keep: (file: string) => boolean }[] = [
  { dir: 'cmaps', keep: (f) => f.endsWith('.bcmap') },
  { dir: 'standard_fonts', keep: (f) => /\.(pfb|ttf)$/.test(f) },
  // The JavaScript-in-PDF engine (quickjs) is left out: Paperboard never runs scripts from a PDF.
  { dir: 'wasm', keep: (f) => /^(jbig2|openjpeg|qcms_bg)\.wasm$|_nowasm_fallback\.js$/.test(f) },
  { dir: 'iccs', keep: (f) => f.endsWith('.icc') }
]

/** Serves PDF.js's run-time files under /pdfjs/ in dev, and copies them into the build. */
function pdfjsAssets(): Plugin {
  return {
    name: 'paperboard-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const [dir, file] = decodeURIComponent((req.url ?? '').split('?')[0]!)
          .replace(/^\//, '')
          .split('/')
        const asset = PDFJS_ASSETS.find((a) => a.dir === dir)
        if (!asset || !file || !asset.keep(file)) return next()
        const path = join(PDFJS_DIR, dir, file)
        if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return next()
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        createReadStream(path).pipe(res)
      })
    },
    generateBundle() {
      for (const { dir, keep } of PDFJS_ASSETS) {
        for (const file of readdirSync(join(PDFJS_DIR, dir)).filter(keep)) {
          this.emitFile({
            type: 'asset',
            fileName: `pdfjs/${dir}/${file}`,
            source: readFileSync(join(PDFJS_DIR, dir, file))
          })
        }
      }
    }
  }
}

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      minify: true,
      // Bundle the updater into main instead of shipping it and its dependencies in node_modules.
      externalizeDeps: { exclude: ['electron-updater'] }
    }
  },
  preload: {
    resolve: { alias },
    build: { minify: true }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias },
    plugins: [react(), tailwindcss(), productionCsp(), pdfjsAssets()],
    server: {
      port: 5176,
      strictPort: true
    },
    build: {
      minify: true,
      rollupOptions: {
        input: resolve(__dirname, 'src/renderer/index.html')
      }
    }
  }
})
