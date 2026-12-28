-- =====================================================================
--  0053 — New projects with their pCloud folder and tracker row (2026-12-28)
--
--  What the desktop app ProjectNamer does, from CVI Tasks: a manager makes a
--  project, and the server builds its folder in pCloud (with the standard
--  structure and templates) and adds its row to CVI_SOW_Tracker.xlsx.
--  One row here per folder made, for a project or a component inside one, so
--    * work that stopped halfway can be finished,
--    * a tracker row waits here while the file is open in Excel,
--    * two people cannot take the same project number at the same moment.
--
--  Only the server (the pcloud Edge Function) writes here. The manager levels read.
--  Adds only. No data is touched or deleted. Safe to run again.
-- =====================================================================

create table if not exists public.project_folders (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid references public.projects(id) on delete set null,
  kind               text not null check (kind in ('small', 'big', 'component')),
  number             int  not null check (number between 1 and 999),
  section            text not null,
  code               text,
  full_name          text not null check (length(trim(full_name)) between 1 and 200),
  city               text,
  folder_name        text not null,
  parent_id          bigint not null,
  parent_path        text not null,
  folder_id          bigint,
  -- What the new project in the app gets: company, lead, department.
  details            jsonb not null default '{}'::jsonb,
  state              text not null default 'running' check (state in ('running', 'ready', 'failed', 'cancelled')),
  error              text,
  busy_until         timestamptz,
  -- none: a component. gone: the project or its folder is not there any more.
  tracker_state      text not null default 'waiting' check (tracker_state in ('none', 'waiting', 'written', 'gone')),
  tracker_error      text,
  tracker_checked_at timestamptz,
  tracker_adds       int  not null default 0,
  created_by         uuid references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now()
);
-- While a folder is being made its number is taken. Afterwards the folder itself holds the number.
create unique index if not exists project_folders_number_idx on public.project_folders (number)
  where kind <> 'component' and state in ('running', 'failed');
create index if not exists project_folders_project_idx on public.project_folders (project_id);
create index if not exists project_folders_open_idx on public.project_folders (created_at)
  where state in ('running', 'failed') or tracker_state = 'waiting';

alter table public.project_folders enable row level security;
drop policy if exists project_folders_read on public.project_folders;
create policy project_folders_read on public.project_folders for select to authenticated
  using (public.is_manager_any());
revoke all on public.project_folders from public, anon, authenticated;
grant select on public.project_folders to authenticated;
grant select, insert, update on public.project_folders to service_role;

-- One writer at a time in the tracker file.
alter table public.pcloud_config add column if not exists tracker_busy_until timestamptz;

-- Open screens refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_folders') then
    execute 'alter publication ' || 'supabase_realtime add table public.project_folders';
  end if;
end $$;

notify pgrst, 'reload schema';
