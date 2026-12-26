-- =====================================================================
--  0052 — Exporting a finished task for the client  (2026-12-26)
--
--  A manager exports a finished task: the handed-in files are copied to
--    <project folder>/EXP/001 - 2026-12-26 - task name
--  in pCloud, and he gets a share link for the client. One row per export.
--
--    * Only the server (the pcloud Edge Function) writes here. The app only reads.
--    * Only the manager levels see exports and their links.
--    * When a finished task is opened again, its link is marked to be stopped;
--      the server then stops it in pCloud and writes down when.
--
--  Adds only. No data is touched or deleted. Safe to run again.
-- =====================================================================

create table if not exists public.task_exports (
  id             uuid primary key default gen_random_uuid(),
  -- A task or project deleted for good leaves its export here: the link may still be open.
  task_id        uuid references public.tasks(id) on delete set null,
  project_id     uuid references public.projects(id) on delete set null,
  exp_folder_id  bigint not null,
  number         int not null check (number > 0),
  name           text not null,
  state          text not null default 'running' check (state in ('running', 'ready', 'failed')),
  error          text,
  folder_id      bigint,
  folder_path    text,
  items          int not null default 0,
  link           text,
  link_id        bigint,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  stop_wanted_at timestamptz,
  stopped_at     timestamptz,
  stopped_by     uuid references public.profiles(id) on delete set null
);
-- A number is used once per EXP folder, and a task is exported once at a time (a double tap).
create unique index if not exists task_exports_number_idx  on public.task_exports (exp_folder_id, number);
create unique index if not exists task_exports_running_idx on public.task_exports (task_id) where state = 'running';
create index if not exists task_exports_task_idx    on public.task_exports (task_id);
create index if not exists task_exports_project_idx on public.task_exports (project_id);
create index if not exists task_exports_due_idx     on public.task_exports (stop_wanted_at) where stop_wanted_at is not null and stopped_at is null;

alter table public.task_exports enable row level security;
drop policy if exists task_exports_read on public.task_exports;
create policy task_exports_read on public.task_exports for select to authenticated
  using (public.is_manager_any());
revoke all on public.task_exports from public, anon, authenticated;
grant select on public.task_exports to authenticated;
grant select, insert, update on public.task_exports to service_role;

-- A finished task opened again: what the client can open is no longer the final work.
create or replace function public.export_stop_on_reopen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'done' and new.status <> 'done' then
    update public.task_exports set stop_wanted_at = now()
     where task_id = new.id and state <> 'failed' and stopped_at is null and stop_wanted_at is null;
  end if;
  return new;
end $$;
revoke all on function public.export_stop_on_reopen() from public, anon, authenticated;

drop trigger if exists tasks_export_stop on public.tasks;
create trigger tasks_export_stop after update of status on public.tasks
  for each row execute function public.export_stop_on_reopen();

-- Open screens refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_exports') then
    execute 'alter publication ' || 'supabase_realtime add table public.task_exports';
  end if;
end $$;

notify pgrst, 'reload schema';
