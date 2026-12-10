// Checks a locale file against en.json: same keys in the same order, the same {placeholders},
// no empty strings. Usage: node scripts/check-locale.mjs <code> [<code> ...]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../src/shared/locales/', import.meta.url))
const load = (code) => JSON.parse(readFileSync(`${dir}${code}.json`, 'utf8'))
const ph = (s) =>
  [...s.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(',')
const en = load('en')
const enKeys = Object.keys(en)
let failed = false
for (const code of process.argv.slice(2)) {
  const problems = []
  let file
  try {
    file = load(code)
  } catch (err) {
    console.log(`${code}: cannot read or parse: ${err.message}`)
    failed = true
    continue
  }
  const keys = Object.keys(file)
  for (const k of enKeys) if (!(k in file)) problems.push(`missing key ${k}`)
  for (const k of keys) if (!(k in en)) problems.push(`extra key ${k}`)
  if (!problems.length && keys.join('\n') !== enKeys.join('\n'))
    problems.push('keys are not in the same order as en.json')
  for (const k of enKeys) {
    const v = file[k]
    if (typeof v !== 'string') continue
    if (!v.trim()) problems.push(`empty value ${k}`)
    if (ph(v) !== ph(en[k])) problems.push(`placeholders differ in ${k}: en {${ph(en[k])}} vs {${ph(v)}}`)
  }
  const same = enKeys.filter((k) => file[k] === en[k] && /[a-z]{3}/.test(en[k]))
  console.log(`${code}: ${problems.length ? problems.length + ' problem(s)' : 'OK'} · ${keys.length} keys`)
  for (const p of problems) console.log('  - ' + p)
  if (same.length) console.log(`  (info) ${same.length} values identical to English: ${same.join(', ')}`)
  if (problems.length) failed = true
}
process.exit(failed ? 1 : 0)
