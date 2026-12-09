// Generates the grayscale app and tray icons as PNG files (no image tools needed).
// Usage: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const PAPER = [0xec, 0xeb, 0xe4, 255]
const INK = [0x1c, 0x1c, 0x1c, 255]
const CLEAR = [0, 0, 0, 0]

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const p = pixel(x, y)
      raw.set(p, y * (size * 4 + 1) + 1 + x * 4)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** A sheet of e-paper: ink frame, a clock dot and three text lines, drawn in a unit square. */
function design(u, v, { transparentOutside }) {
  const inset = 0.08
  const frame = 0.055
  if (u < inset || v < inset || u > 1 - inset || v > 1 - inset) return transparentOutside ? CLEAR : PAPER
  if (u < inset + frame || v < inset + frame || u > 1 - inset - frame || v > 1 - inset - frame) return INK
  // Clock: ring centred in the upper half.
  const cx = 0.5
  const cy = 0.4
  const d = Math.hypot(u - cx, v - cy)
  if (d > 0.15 && d < 0.2) return INK
  // Hands: 12 o'clock and 3 o'clock.
  if (Math.abs(u - cx) < 0.022 && v > cy - 0.13 && v < cy + 0.01) return INK
  if (Math.abs(v - cy) < 0.022 && u > cx - 0.01 && u < cx + 0.1) return INK
  // Lines of text below.
  const lines = [0.7, 0.79]
  for (const ly of lines) {
    if (Math.abs(v - ly) < 0.024 && u > 0.26 && u < (ly === 0.7 ? 0.74 : 0.6)) return INK
  }
  return transparentOutside ? PAPER : PAPER
}

function render(size, opts, supersample = 4) {
  return png(size, (x, y) => {
    // Supersample for smooth edges.
    const acc = [0, 0, 0, 0]
    for (let sy = 0; sy < supersample; sy++) {
      for (let sx = 0; sx < supersample; sx++) {
        const c = design((x + (sx + 0.5) / supersample) / size, (y + (sy + 0.5) / supersample) / size, opts)
        for (let i = 0; i < 4; i++) acc[i] += c[i]
      }
    }
    const n = supersample * supersample
    return acc.map((a) => Math.round(a / n))
  })
}

function write(rel, buf) {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, buf)
  console.log('wrote', rel, buf.length, 'bytes')
}

write('build/icon.png', render(512, { transparentOutside: true }))
write('resources/icon.png', render(256, { transparentOutside: true }))
write('resources/tray.png', render(32, { transparentOutside: true }))
