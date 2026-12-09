// electron-builder afterPack hook: removes Chromium files this app never uses, to make the installer smaller.
// dxcompiler.dll / dxil.dll are the DirectX shader compiler, only loaded for WebGPU. Paperboard draws with
// plain HTML/SVG and never uses WebGPU, so they are safe to drop (about 25 MB unpacked).
const { existsSync, rmSync, statSync } = require('node:fs')
const { join } = require('node:path')

const UNUSED_WINDOWS_FILES = ['dxcompiler.dll', 'dxil.dll']

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  let saved = 0
  for (const name of UNUSED_WINDOWS_FILES) {
    const file = join(context.appOutDir, name)
    if (!existsSync(file)) continue
    saved += statSync(file).size
    rmSync(file)
  }
  if (saved) console.log(`  • after-pack: removed unused WebGPU files (${(saved / 1048576).toFixed(1)} MB)`)
}
