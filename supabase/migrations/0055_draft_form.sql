-- =====================================================================
--  0055 — A draft opens in the normal new-task window  (2026-12-29)
--
--  A draft kept only its title, people, deadline, project, priority and
--  company. It now also keeps the rest of the window (subject, checklist,
--  start, folder, pCloud files, each person's part), so it opens as it was
--  left and the task is created from there.
--
--  Adds one empty column. No draft is changed. The rule that only its writer
--  sees a draft (0036) covers it too. Safe to run again.
-- =====================================================================

alter table public.task_drafts add column if not exists form jsonb;

notify pgrst, 'reload schema';
