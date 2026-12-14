// Builds supabase/setup-all.sql: reset + every migration, to paste once in the Supabase SQL editor.
// Run: node scripts/build-setup-all.mjs   (a test fails if the file is out of date)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function buildSetupAll(reset, migrations) {
  const head = `-- =====================================================================
--  CVI Tasks — FULL SETUP in one paste (generated; do not edit by hand).
--  !!! WIPES EVERY PROJECT, TASK AND PERSON, then creates everything from
--  migrations ${migrations[0][0]} … ${migrations[migrations.length - 1][0]}.
--  ONLY FOR A NEW, EMPTY DATABASE. It refuses to run on one with data.
--  For a database in use, run only the new migrations/00xx_*.sql files.
-- =====================================================================
`
  // Ends with a result row, so a successful run is visible in the SQL editor.
  const check = `
-- ===== check =====
-- Expect: new_functions_found = 5, open_to_outsiders = 0.
notify pgrst, 'reload schema';
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('tag_person','queue_reminders','in_closed_round','office_summary','close_project')) as new_functions_found,
  (select count(*) from information_schema.routine_privileges
     where routine_schema = 'public' and grantee in ('anon','PUBLIC')) as open_to_outsiders;
`
  return [head, '-- ===== reset-live.sql =====\n', reset, ...migrations.map(([name, sql]) => `\n-- ===== migrations/${name} =====\n${sql}`), check].join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const dir = path.join(root, 'supabase/migrations')
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  const out = buildSetupAll(readFileSync(path.join(root, 'supabase/reset-live.sql'), 'utf8'), files.map((f) => [f, readFileSync(path.join(dir, f), 'utf8')]))
  writeFileSync(path.join(root, 'supabase/setup-all.sql'), out)
  console.log(`wrote supabase/setup-all.sql (${files.length} migrations)`)
}
