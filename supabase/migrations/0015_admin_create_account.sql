-- =====================================================================
--  0015 — Admin creates logins inside the database  (2026-12-06)
--
--  The People page used to call Supabase Auth's sign-up with
--  <username>@cvi-tasks.local. Supabase Auth now refuses that address
--  ("Email address ... is invalid"), so no new account could be made.
--  The login address itself still works for signing in; only sign-up
--  checks it. This function makes the login the way the seed does:
--  invite + auth user + identity, no e-mail sent. Admin only.
-- =====================================================================

create or replace function public.admin_create_account(
  p_username text, p_full_name text, p_role public.user_role,
  p_department uuid, p_phone text, p_password text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_username text := lower(trim(p_username));
  v_email    text := v_username || '@cvi-tasks.local';
  v_id       uuid := gen_random_uuid();
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if v_username !~ '^[a-z0-9._-]+$' then raise exception 'Username can only use a-z, 0-9, dot, dash'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  if exists (select 1 from auth.users where email = v_email) then
    raise exception 'Username % is already taken', v_username;
  end if;

  insert into public.invites (username, full_name, role, department_id, phone)
  values (v_username, coalesce(nullif(trim(p_full_name), ''), v_username), coalesce(p_role, 'member'), p_department, p_phone)
  on conflict (username) do update set full_name = excluded.full_name, role = excluded.role,
    department_id = excluded.department_id, phone = excluded.phone;

  insert into public.account_passwords (username, password) values (v_username, p_password)
  on conflict (username) do update set password = excluded.password, updated_at = now();

  -- handle_new_user() turns the invite into the profile.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(p_password, gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  return v_id;
end $$;

-- ---------------------------------------------------------------------
--  Permissions (the same list as 0013, plus admin_create_account)
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.my_role(), public.my_dept(), public.is_admin(), public.is_staff_manager(), public.is_top(), public.is_manager_any(),
  public.can_see_task_row(public.tasks), public.can_see_task(uuid), public.can_manage_task_row(public.tasks),
  public.can_manage_task(uuid), public.can_see_project(uuid), public.manages_project(uuid),
  public.in_closed_round(uuid), public.task_is_live(uuid),
  public.is_doer(uuid), public.is_owner(uuid)
to authenticated;
grant execute on function
  public.assign_task(uuid, uuid), public.set_task_team(uuid, uuid[], uuid[]),
  public.tag_person(uuid, uuid), public.untag_person(uuid, uuid),
  public.acknowledge_task(uuid), public.request_extension(uuid, timestamptz, text), public.decide_extension(uuid, boolean),
  public.review_task(uuid, public.review_decision, text),
  public.mark_me_free(), public.free_people(timestamptz),
  public.close_project(uuid, text), public.undo_close_project(uuid), public.reopen_project(uuid),
  public.pause_project(uuid, text), public.resume_project(uuid), public.stalled_projects(),
  public.office_summary(uuid, timestamptz), public.weekly_report(timestamptz),
  public.save_push_subscription(text, text, text, text), public.delete_push_subscription(text),
  public.update_my_settings(text, text, text), public.admin_set_password(uuid, text),
  public.admin_create_account(text, text, public.user_role, uuid, text, text)
to authenticated;

notify pgrst, 'reload schema';
