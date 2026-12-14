-- =====================================================================
--  0040 — Admin edits anyone's name and login name  (2026-12-14)
--
--  The People page gets an "edit person" window. Name, phone, role and
--  picture were already editable; the login name (username) was not,
--  because it is also the login address <username>@cvi-tasks.local.
--  This function changes both together and keeps the saved company
--  password under the new name. Nothing is deleted. Admin only.
-- =====================================================================

create or replace function public.admin_update_account(p_user uuid, p_username text, p_full_name text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_old  text;
  v_new  text := lower(trim(coalesce(p_username, '')));
  v_name text := trim(coalesce(p_full_name, ''));
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  select username into v_old from public.profiles where id = p_user;
  if v_old is null then raise exception 'No such person'; end if;
  if v_name = '' then raise exception 'Name is required'; end if;
  if v_new !~ '^[a-z0-9._-]{2,32}$' then raise exception 'Username can only use a-z, 0-9, dot, dash (2 to 32)'; end if;

  if v_new <> v_old then
    if exists (select 1 from public.profiles where username = v_new and id <> p_user)
       or exists (select 1 from auth.users where email = v_new || '@cvi-tasks.local' and id <> p_user)
       or exists (select 1 from public.invites where username = v_new) then
      raise exception 'Username % is already taken', v_new;
    end if;
    update auth.users set email = v_new || '@cvi-tasks.local', updated_at = now() where id = p_user;
    update auth.identities
       set identity_data = identity_data || jsonb_build_object('email', v_new || '@cvi-tasks.local'), updated_at = now()
     where user_id = p_user and provider = 'email';
    update public.account_passwords set username = v_new, updated_at = now() where username = v_old;
  end if;

  update public.profiles set username = v_new, full_name = v_name where id = p_user;
end $$;

revoke execute on function public.admin_update_account(uuid, text, text) from public, anon;
grant execute on function public.admin_update_account(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
