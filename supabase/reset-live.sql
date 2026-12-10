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
