# Projects with folders: implementation plan

**Goal:** create a CVI project, its pCloud folder and its tracker row from the app.
**Architecture:** pure rules in `supabase/functions/_shared/`, shared by the browser and the server; the flow runs in the existing `pcloud` Edge Function; a table records each job.
**Spec:** `docs/superpowers/specs/2026-12-28-projects-with-folders-design.md`

## Global constraints
- The Edge Function stays one file to paste: `scripts/sync-functions.mjs` copies the shared files into `index.ts`, a test checks it.
- The owner runs SQL, deploys the function, and says when to commit and push. The real tracker is never written while testing.

## Review focus (each has a test)
1. Tracker saved by Excel (shared strings) and by ProjectNamer (inline strings): both work.
2. A middle number (a freed one): rows, links and dropdowns below it move together.
3. pCloud stops halfway: nothing doubled when finished later.
4. Two managers take the same number at once: the second is refused.
5. Tracker open in Excel, or row erased by a later save: the row waits, or is put back.

## Tasks
1. `_shared/namerCore.ts`: names, codes, numbers, warnings. Test `tests/unit/namerCore.test.ts`.
2. `_shared/trackerXml.ts`: `readTracker(files)`, `addTrackerRows(files, rows)`. Test `tests/unit/trackerXml.test.ts`; also open results in openpyxl and Excel on copies.
3. `0053_project_folders.sql`. Test `tests/db/project_folders.test.ts`.
4. `_shared/namerServer.ts` + actions `namer-info`, `project-create`, `component-list`, `component-create`, `folder-finish`, `tracker-sync`. Test `tests/unit/namerServer.test.ts` against a pretend pCloud.
5. Screens: `src/features/projects/{namerApi,NewProjectDialog,FolderStatus,ComponentsDialog}`, wired into ProjectsPage and ProjectPage.
6. Master folder on P:, all tests, screens in Safari's and Chrome's engines.
