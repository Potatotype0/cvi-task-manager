-- 0039: a short subject for each task (owner's call, 2026-12-14).
--
-- The title can be long; the subject is the few words shown on the "who is on what" grid
-- (e.g. "واجهة بيت ياسر"). Empty subject: the grid shows the title as before.
-- Adds one column, changes no data. Safe to run again.

alter table public.tasks add column if not exists subject text
  check (subject is null or length(trim(subject)) between 1 and 60);

notify pgrst, 'reload schema';
