-- =====================================================================
--  !!! THIS DELETES EVERY PROJECT, TASK AND PERSON IN THE APP !!!
--  Only for an EMPTY database. To add new features to a database in use,
--  run the new migrations/00xx_*.sql files one by one instead.
--
--  Safety lock (added 2026-12-14 after staging was wiped by mistake): if the
--  database has any project or task, this stops with an error and NOTHING is
--  deleted. To wipe on purpose, put this line first and run again:
--    select set_config('cvi.allow_wipe', 'yes', false);
-- =====================================================================
do $$
declare v_has boolean := false;
begin
  if coalesce(current_setting('cvi.allow_wipe', true), '') = 'yes' then return; end if;
  if to_regclass('public.tasks') is not null then
    execute 'select exists (select 1 from public.tasks)' into v_has;
  end if;
  if not v_has and to_regclass('public.projects') is not null then
    execute 'select exists (select 1 from public.projects)' into v_has;
  end if;
  if v_has then
    raise exception 'STOPPED: this database has projects or tasks, and this file would delete them all. Nothing was changed. Run the new migrations one by one instead.';
  end if;
end $$;

-- CVI Tasks v0.1 — wipe the live database's app tables before a clean start.
--
-- The app is not in real use yet, so v0.1 starts from an empty database.
-- Run in the Supabase SQL editor, in this order:
--   1. this file
--   2. supabase/migrations/0001_core.sql, 0002_..., ... up to the last number, one by one
--
-- Sign-in accounts (auth.users) are NOT touched. 0001_core.sql re-links the
-- existing admin login (admin@cvi-tasks.local) to a fresh admin profile.
-- Other old staff logins stay in Authentication > Users; delete them there
-- by hand if they are not coming back.

-- File-storage rules live in the storage schema, so dropping public leaves them behind.
drop policy if exists task_files_read     on storage.objects;
drop policy if exists task_files_write    on storage.objects;
drop policy if exists task_files_delete   on storage.objects;
drop policy if exists task_files_delete_forever on storage.objects;
drop policy if exists request_files_read  on storage.objects;
drop policy if exists request_files_write on storage.objects;

drop schema if exists public cascade;
create schema public;
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables    to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;

-- Old trigger on auth.users pointed at the dropped public.handle_new_user(); 0001 recreates it.
drop trigger if exists on_auth_user_created on auth.users;
