// Runs Vitest from the canonical path of the project folder.
// On Windows a working directory like "d:\project" (lowercase drive letter, as VS Code
// terminals often use) makes Vitest load itself twice and fail with
// "Vitest failed to find the runner". realpathSync.native returns "D:\project".
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'

const cwd = realpathSync.native(process.cwd())
const require = createRequire(join(cwd, 'package.json'))
const vitestBin = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs')
const res = spawnSync(process.execPath, [vitestBin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' })
process.exit(res.status ?? 1)
