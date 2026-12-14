-- =====================================================================
--  First part of setup-all.sql: for a BRAND-NEW, EMPTY Supabase project only.
--
--  Nothing in this project deletes the app's data any more (owner's rule,
--  2026-12-14, after staging was wiped by the old reset file). This file
--  deletes nothing: if the app is already in the database, even with no
--  projects or tasks, it stops with an error and NOTHING changes.
--  There is no switch to turn this off.
--
--  To add new features to a database in use, run ONLY the new
--  migrations/00xx_*.sql files, one by one, in number order.
-- =====================================================================
do $$
begin
  if to_regclass('public.profiles') is not null or to_regclass('public.tasks') is not null then
    raise exception 'STOPPED: this database already has CVI Tasks in it. This file is only for a brand-new project, and nothing was changed. To add new features, run only the new migrations/00xx files one by one.';
  end if;
end $$;

grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables    to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;
