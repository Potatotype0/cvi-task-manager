-- 0044: ProjectNamer (the desktop app that builds project folders on pCloud) adds each new project here too.
-- It has no login, so it calls one function with a shared token. The token is kept in app_secrets, a table
-- nobody can read through the API (RLS on, no policies). The function only ADDS a project, or fills an empty
-- folder path on one that is already there: it never renames, deletes or changes anything else.
-- The token itself is set once by hand in the SQL editor (it is not in this file):
--   insert into public.app_secrets (name, value) values ('namer_token', '<token>')
--   on conflict (name) do update set value = excluded.value;

create table if not exists public.app_secrets (
  name  text primary key,
  value text not null
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from public, anon, authenticated;

create or replace function public.namer_add_project(p_token text, p_code text, p_name text, p_type text, p_folder text)
returns text language plpgsql security definer set search_path = public as $$
declare
  want text := (select value from public.app_secrets where name = 'namer_token');
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_type public.project_type;
  v_id uuid;
begin
  if want is null or coalesce(p_token, '') = '' or p_token <> want then raise exception 'NAMER_BAD_TOKEN'; end if;
  if v_code !~ '^[0-9]{3}-[A-Z]{2,4}(-[A-Z0-9]{1,4})?$' then raise exception 'NAMER_BAD_CODE'; end if;
  if v_name = '' or length(v_name) > 200 then raise exception 'NAMER_BAD_NAME'; end if;
  v_type := case lower(coalesce(p_type, ''))
    when 'commercial' then 'commercial' when 'industrial' then 'industrial'
    when 'services' then 'services' else 'residential' end;

  select id into v_id from public.projects where code = v_code;
  if v_id is not null then
    update public.projects set folder_path = nullif(trim(p_folder), '')
     where id = v_id and coalesce(trim(folder_path), '') = '';
    return 'exists';
  end if;

  insert into public.projects (code, name, type, status, folder_path, created_by)
  values (v_code, v_name, v_type, 'active', nullif(trim(p_folder), ''), null);
  return 'added';
end $$;

revoke all on function public.namer_add_project(text, text, text, text, text) from public;
grant execute on function public.namer_add_project(text, text, text, text, text) to anon, authenticated;
