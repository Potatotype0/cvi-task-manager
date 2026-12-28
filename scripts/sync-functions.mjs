// Puts the ProjectNamer part (supabase/functions/_shared/*) into supabase/functions/pcloud/index.ts, so that one
// file can be pasted in the Supabase dashboard. Run: node scripts/sync-functions.mjs   (a test fails if it is out of date)
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FROM = 'Change those files, not this part. ──\n', TO = '// ── end of ProjectNamer ──'
const lf = (s) => s.replace(/\r\n/g, '\n')

/** index.ts with fresh copies of the shared files (their imports from each other are not needed in one file). */
export function withNamer(index, files) {
  const src = lf(index), a = src.indexOf(FROM) + FROM.length, b = src.indexOf(TO)
  if (a < FROM.length || b < 0) throw new Error('the ProjectNamer markers are missing in index.ts')
  const copy = files.map((f) => lf(f).replace(/^import [\s\S]*? from '\.\/[^']+'\n/gm, '').trim()).join('\n\n')
  return `${src.slice(0, a)}${copy}\n${src.slice(b)}`
}
export const NAMER_FILES = ['namerCore.ts', 'trackerXml.ts', 'namerServer.ts']

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../supabase/functions')
  const index = path.join(dir, 'pcloud/index.ts')
  writeFileSync(index, withNamer(readFileSync(index, 'utf8'), NAMER_FILES.map((f) => readFileSync(path.join(dir, '_shared', f), 'utf8'))))
  console.log('wrote supabase/functions/pcloud/index.ts')
}
