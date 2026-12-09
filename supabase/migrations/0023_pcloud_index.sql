-- 0023: a copy of the pCloud folder tree, so the picker opens folders at once and can search
-- everywhere (round 2, step 2). Names, types, sizes and dates only; the files stay in pCloud.
--
--   * Only the `pcloud` Edge Function (service role) writes it: it refreshes a folder whenever someone
--     opens it, and re-reads the whole top folder at most once a day.
--   * Anyone signed in may read the part inside the admin's top folder (the admin: all of it).
--   * path is from the pCloud root, like the P: drive: '/Meow City/03 Design/Plan.rvt'.

create table if not exists public.pcloud_items (
  kind      text not null check (kind in ('folder', 'file')),
  item_id   bigint not null,
  parent_id bigint,
  name      text not null,
  ext       text not null default '',
  size      bigint not null default 0,
  modified  timestamptz,
  path      text not null,
  seen_at   timestamptz not null default now(),
  primary key (kind, item_id)
);
create index if not exists pcloud_items_parent_idx on public.pcloud_items (parent_id);
create index if not exists pcloud_items_path_idx on public.pcloud_items (path text_pattern_ops);
create index if not exists pcloud_items_ext_idx on public.pcloud_items (ext);

-- Where the top folder is, as a pCloud path ('/Projects'), and when the whole tree was last read.
alter table public.pcloud_config add column if not exists top_cloud_path text;
alter table public.pcloud_config add column if not exists indexed_at timestamptz;

-- The top as a path: '/' for the whole pCloud, null while not known yet (the function fills it in).
create or replace function public.pcloud_top_path() returns text
language sql stable security definer set search_path = public as $$
  select case when c.top_folder_id = 0 then '/' else c.top_cloud_path end from public.pcloud_config c where c.id = 1
$$;

create or replace function public.pcloud_visible(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
    public.is_admin()
    or coalesce((select t = '/' or p_path = t or left(p_path, length(t) + 1) = t || '/'
                 from (select public.pcloud_top_path() as t) x), false))
$$;

alter table public.pcloud_items enable row level security;
drop policy if exists pcloud_items_read on public.pcloud_items;
create policy pcloud_items_read on public.pcloud_items for select to authenticated
  using (public.pcloud_visible(path));
revoke all on public.pcloud_items from public, anon, authenticated;
grant select on public.pcloud_items to authenticated;

-- Setting the top now also records its pCloud path.
drop function if exists public.admin_set_pcloud_top(bigint, text);
create or replace function public.admin_set_pcloud_top(p_folder_id bigint, p_path text, p_cloud_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  update public.pcloud_config
     set top_folder_id  = coalesce(p_folder_id, 0),
         top_path       = case when coalesce(p_folder_id, 0) = 0 then null else nullif(trim(p_path), '') end,
         top_cloud_path = case when coalesce(p_folder_id, 0) = 0 then '/' else nullif(trim(p_cloud_path), '') end,
         indexed_at     = null
   where id = 1;
  if not found then raise exception 'pCloud is not connected'; end if;
end $$;

-- Disconnecting forgets the copy too.
create or replace function public.admin_disconnect_pcloud()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  delete from public.pcloud_config where id = 1;
  delete from public.pcloud_items;
end $$;

-- Status now says where the top is as a pCloud path and when the tree was last read.
drop function if exists public.pcloud_status();
create or replace function public.pcloud_status()
returns table (connected boolean, top_folder_id bigint, top_path text, top_cloud_path text, indexed_at timestamptz, connected_at timestamptz)
language sql stable security definer set search_path = public as $$
  select true, c.top_folder_id, c.top_path, public.pcloud_top_path(), c.indexed_at, c.connected_at from public.pcloud_config c where c.id = 1
  union all
  select false, 0::bigint, null::text, null::text, null::timestamptz, null::timestamptz where not exists (select 1 from public.pcloud_config)
$$;

revoke all on function public.admin_set_pcloud_top(bigint, text, text), public.admin_disconnect_pcloud(),
  public.pcloud_status(), public.pcloud_top_path(), public.pcloud_visible(text) from public, anon;
grant execute on function public.admin_set_pcloud_top(bigint, text, text), public.admin_disconnect_pcloud(),
  public.pcloud_status(), public.pcloud_top_path(), public.pcloud_visible(text) to authenticated;

notify pgrst, 'reload schema';
