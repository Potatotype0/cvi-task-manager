-- 0021: pCloud for the whole company, and pCloud files on tasks (owner's call 2026-12-09, option A).
--
--   * The admin connects pCloud ONCE. The key is kept in pcloud_config, which nobody can read from the
--     app: no policies, no grants. Only the `pcloud` Edge Function (service role) reads it, so being
--     signed in to CVI Tasks is enough to browse, and no employee's browser ever holds the key.
--   * The admin can make one folder the top: browsing and downloads stay inside it.
--   * task_pcloud_files: the files a giver picked for a task (several, from several folders).
--     Whoever can see the task sees them; whoever can manage it (giver, managers) adds / removes.
-- See docs/superpowers/specs/2026-12-09-pcloud-company-files-design.md.

create table if not exists public.pcloud_config (
  id            int primary key default 1 check (id = 1),
  token         text not null,
  host          text not null default 'api.pcloud.com' check (host in ('api.pcloud.com', 'eapi.pcloud.com')),
  top_folder_id bigint not null default 0,
  top_path      text,
  connected_by  uuid references public.profiles(id) on delete set null,
  connected_at  timestamptz not null default now()
);
alter table public.pcloud_config enable row level security;
revoke all on public.pcloud_config from public, anon, authenticated;

create or replace function public.admin_set_pcloud(p_token text, p_host text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if coalesce(length(trim(p_token)), 0) < 10 then raise exception 'Invalid pCloud token'; end if;
  insert into public.pcloud_config (id, token, host, connected_by)
  values (1, trim(p_token), coalesce(nullif(p_host, ''), 'api.pcloud.com'), auth.uid())
  on conflict (id) do update set token = excluded.token, host = excluded.host,
    connected_by = excluded.connected_by, connected_at = now();
end $$;

create or replace function public.admin_set_pcloud_top(p_folder_id bigint, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  update public.pcloud_config
     set top_folder_id = coalesce(p_folder_id, 0),
         top_path = case when coalesce(p_folder_id, 0) = 0 then null else nullif(trim(p_path), '') end
   where id = 1;
  if not found then raise exception 'pCloud is not connected'; end if;
end $$;

create or replace function public.admin_disconnect_pcloud()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  delete from public.pcloud_config where id = 1;
end $$;

-- What everyone may know: is it connected, where is the top, since when. Never the token.
create or replace function public.pcloud_status()
returns table (connected boolean, top_folder_id bigint, top_path text, connected_at timestamptz)
language sql stable security definer set search_path = public as $$
  select true, c.top_folder_id, c.top_path, c.connected_at from public.pcloud_config c where c.id = 1
  union all
  select false, 0::bigint, null::text, null::timestamptz where not exists (select 1 from public.pcloud_config)
$$;

revoke all on function public.admin_set_pcloud(text, text), public.admin_set_pcloud_top(bigint, text),
  public.admin_disconnect_pcloud(), public.pcloud_status() from public, anon;
grant execute on function public.admin_set_pcloud(text, text), public.admin_set_pcloud_top(bigint, text),
  public.admin_disconnect_pcloud(), public.pcloud_status() to authenticated;

-- Files picked for a task.
create table if not exists public.task_pcloud_files (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  file_id    bigint not null,
  name       text not null check (length(name) between 1 and 300),
  path       text not null check (length(path) <= 1000),
  ext        text not null default '' check (length(ext) <= 12),
  size       bigint not null default 0 check (size >= 0),
  added_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (task_id, file_id)
);
create index if not exists task_pcloud_files_task_idx on public.task_pcloud_files (task_id);

alter table public.task_pcloud_files enable row level security;

drop policy if exists pcloud_files_read on public.task_pcloud_files;
create policy pcloud_files_read on public.task_pcloud_files for select to authenticated
  using (public.can_see_task(task_id));

drop policy if exists pcloud_files_add on public.task_pcloud_files;
create policy pcloud_files_add on public.task_pcloud_files for insert to authenticated
  with check (public.can_manage_task(task_id) and added_by = auth.uid());

drop policy if exists pcloud_files_remove on public.task_pcloud_files;
create policy pcloud_files_remove on public.task_pcloud_files for delete to authenticated
  using (public.can_manage_task(task_id));

grant select, insert, delete on public.task_pcloud_files to authenticated;

-- Open task windows refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_pcloud_files') then
    execute 'alter publication ' || 'supabase_realtime add table public.task_pcloud_files';
  end if;
end $$;

notify pgrst, 'reload schema';
