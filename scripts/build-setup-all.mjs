// Builds supabase/setup-all.sql: reset + every migration, to paste once in the Supabase SQL editor.
// Run: node scripts/build-setup-all.mjs   (a test fails if the file is out of date)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function buildSetupAll(reset, migrations) {
  const head = `-- =====================================================================
--  CVI Tasks — FULL SETUP in one paste (generated; do not edit by hand).
--  Wipes the app's tables, then creates everything from migrations
--  ${migrations[0][0]} … ${migrations[migrations.length - 1][0]}.
--  Sign-in accounts are kept. Paste all of it into the SQL editor, click Run.
-- =====================================================================
`
  return [head, '-- ===== reset-live.sql =====\n', reset, ...migrations.map(([name, sql]) => `\n-- ===== migrations/${name} =====\n${sql}`)].join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const dir = path.join(root, 'supabase/migrations')
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  const out = buildSetupAll(readFileSync(path.join(root, 'supabase/reset-live.sql'), 'utf8'), files.map((f) => [f, readFileSync(path.join(dir, f), 'utf8')]))
  writeFileSync(path.join(root, 'supabase/setup-all.sql'), out)
  console.log(`wrote supabase/setup-all.sql (${files.length} migrations)`)
}
