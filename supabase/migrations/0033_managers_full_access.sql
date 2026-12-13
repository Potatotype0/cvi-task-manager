-- 0033: no "you don't have access" for the managers (owner's call, 2026-12-13).
--
-- Mahmood (top_manager), Adel and Reda (manager) run the work, so every rule about tasks,
-- projects, teams and the trash lets them through:
--
--   * Mahmood can be المسؤول (in charge) of a task. The new-task form puts the person giving the
--     task in charge by default, and until now only role 'manager' was accepted there, so Mahmood
--     got "ليست لديك صلاحية" on every task he made. Admin, top manager and managers are accepted.
--   * Undo closing a project: any manager level (was: the closer for 10 minutes, or the admin).
--   * Delete for good from the trash: the managers too (was: admin and top manager).
--   * Teams page: Mahmood manages both teams (Office and Site), not only their own manager.
--   * Chat: a mention of a manager always reaches them (they see every task anyway).
--
-- Still admin-only: accounts and passwords (People page) and connecting the company pCloud.
-- Members keep their limits (they give tasks only to themselves, cannot be put in charge).
-- Safe to run again.

-- ---------------------------------------------------------------------
--  1. Who can be in charge of a task
-- ---------------------------------------------------------------------
create or replace function public.can_be_in_charge(p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_profile and p.active
                   and p.role::text in ('admin', 'top_manager', 'manager'))
$$;
revoke all on function public.can_be_in_charge(uuid) from public, anon;
grant execute on function public.can_be_in_charge(uuid) to authenticated;

-- Same as 0011, with the in-charge rule above.
create or replace function public.set_task_team(p_task uuid, p_doers uuid[], p_owners uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
  v_doers  uuid[] := array(select distinct x from unnest(coalesce(p_doers, '{}')) x where x is not null);
  v_owners uuid[] := array(select distinct x from unnest(coalesce(p_owners, '{}')) x where x is not null);
  v_first_doer  uuid := (coalesce(p_doers, '{}'))[1];
  v_first_owner uuid := (coalesce(p_owners, '{}'))[1];
  x uuid;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found or auth.uid() is null or not public.can_manage_task_row(t) then
    raise exception 'Only the task owner or a manager can edit task details';
  end if;
  foreach x in array v_doers loop perform public.check_assignee(x); end loop;
  foreach x in array v_owners loop
    if not public.can_be_in_charge(x) then
      raise exception 'only managers can be in charge of a task';
    end if;
  end loop;

  -- Activity: who joined and who left.
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  select p_task, t.project_id, auth.uid(), 'assigned', d::text from unnest(v_doers) d
   where not exists (select 1 from public.task_team m where m.task_id = p_task and m.user_id = d and m.role = 'doer');
  insert into public.activity_log (task_id, project_id, actor_id, action, old_value)
  select p_task, t.project_id, auth.uid(), 'unassigned', m.user_id::text from public.task_team m
   where m.task_id = p_task and m.role = 'doer' and not (m.user_id = any(v_doers));

  delete from public.task_team where task_id = p_task
     and ((role = 'doer' and not (user_id = any(v_doers))) or (role = 'owner' and not (user_id = any(v_owners))));
  insert into public.task_team (task_id, user_id, role)
  select p_task, d, 'doer' from unnest(v_doers) d on conflict do nothing;
  insert into public.task_team (task_id, user_id, role)
  select p_task, o, 'owner' from unnest(v_owners) o on conflict do nothing;

  -- Keep the first doer / first owner on the task row (old screens, reports).
  update public.tasks
     set assignee_id = v_first_doer,
         reviewer_id = case when approval_required then coalesce(v_first_owner, reviewer_id) else reviewer_id end
   where id = p_task
     and (assignee_id is distinct from v_first_doer
          or (approval_required and v_first_owner is not null and reviewer_id is distinct from v_first_owner));
end $$;

-- ---------------------------------------------------------------------
--  2. Undo closing a project: the closer for 10 minutes, or any manager level
-- ---------------------------------------------------------------------
create or replace function public.undo_close_project(p_project uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.project_rounds;
begin
  select * into r from public.project_rounds where project_id = p_project order by number desc limit 1;
  if r.closed_at is null then raise exception 'Project is not closed'; end if;
  if not (public.is_manager_any() or (r.closed_by = auth.uid() and r.closed_at > now() - interval '10 minutes')) then
    raise exception 'only the person who closed it (within 10 minutes) or a manager can undo';
  end if;
  update public.project_rounds set closed_at = null, closed_by = null, close_note = null where id = r.id;
  update public.projects set status = 'active' where id = p_project;
  perform public.project_log(p_project, 'project_close_undone');
end $$;

-- ---------------------------------------------------------------------
--  3. Delete for good from the trash: every manager level
-- ---------------------------------------------------------------------
create or replace function public.can_delete_forever() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role()::text in ('admin', 'top_manager', 'manager'), false)
$$;

-- ---------------------------------------------------------------------
--  4. Teams: the admin and Mahmood manage every team, a team manager their own
-- ---------------------------------------------------------------------
create or replace function public.manages_team(p_label uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.labels l where l.id = p_label and l.kind = 'team'
                   and (l.manager_id = auth.uid()
                        or coalesce(public.my_role()::text in ('admin', 'top_manager'), false)))
$$;

-- ---------------------------------------------------------------------
--  5. Chat: every manager level counts as on the task (they see every task)
-- ---------------------------------------------------------------------
create or replace function public.on_task(p_task uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.active
                   and p.role::text in ('admin', 'top_manager', 'manager'))
      or exists (select 1 from public.tasks t where t.id = p_task
                   and p_user in (t.created_by, t.given_by, t.assignee_id, t.reviewer_id))
      or exists (select 1 from public.task_team m where m.task_id = p_task and m.user_id = p_user)
      or exists (select 1 from public.task_people p where p.task_id = p_task and p.user_id = p_user)
$$;

notify pgrst, 'reload schema';
