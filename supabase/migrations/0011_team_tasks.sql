-- =====================================================================
--  0011 — Several people per task, file types to hand in  (2026-11-29)
--
--  * المكلَّفون (doers): one shared task can have several people doing it.
--    tasks.assignee_id stays as the FIRST doer, so old screens and reports
--    keep working; every doer is a row in task_team (role 'doer').
--  * المسؤولون (owners): the managers in charge (Adel / Reda). Either one
--    can approve or send back the work. tasks.reviewer_id = the first one.
--  * required_file_types: which kinds of file the hand-in must be
--    (Revit, PDF, PowerPoint, Excel).
-- =====================================================================

create table public.task_team (
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       text not null check (role in ('doer','owner')),
  added_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (task_id, user_id, role)
);
create index task_team_user_idx on public.task_team (user_id, role);

-- Everyone already doing a task becomes its first doer.
insert into public.task_team (task_id, user_id, role, added_by)
select id, assignee_id, 'doer', given_by from public.tasks where assignee_id is not null
on conflict do nothing;

alter table public.tasks
  add column required_file_types text[] not null default '{}'
    check (required_file_types <@ array['revit','pdf','pptx','excel']);

-- ---------------------------------------------------------------------
--  Who is who on a task
-- ---------------------------------------------------------------------
create or replace function public.is_doer(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
       exists (select 1 from public.tasks t where t.id = p_task and t.assignee_id = auth.uid())
    or exists (select 1 from public.task_team m where m.task_id = p_task and m.user_id = auth.uid() and m.role = 'doer'))
$$;

create or replace function public.is_owner(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
       exists (select 1 from public.tasks t where t.id = p_task and t.reviewer_id = auth.uid())
    or exists (select 1 from public.task_team m where m.task_id = p_task and m.user_id = auth.uid() and m.role = 'owner'))
$$;

-- Seeing a task: also every doer and owner on it.
create or replace function public.can_see_task_row(t public.tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.is_top()
    or t.created_by  = auth.uid()
    or t.given_by    = auth.uid()
    or t.assignee_id = auth.uid()
    or t.reviewer_id = auth.uid()
    or exists (select 1 from public.task_people p where p.task_id = t.id and p.user_id = auth.uid())
    or exists (select 1 from public.task_team m where m.task_id = t.id and m.user_id = auth.uid()))
$$;

-- The first doer is always on the team too (insert, reassign, accepted request).
create or replace function public.task_team_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    insert into public.task_team (task_id, user_id, role, added_by)
    values (new.id, new.assignee_id, 'doer', coalesce(auth.uid(), new.given_by))
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger tasks_team_sync after insert or update on public.tasks
  for each row execute function public.task_team_sync();

-- ---------------------------------------------------------------------
--  Set the whole team in one call (new task form, task panel)
-- ---------------------------------------------------------------------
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
  -- المسؤولون are the lower managers only.
  if exists (select 1 from unnest(v_owners) o left join public.profiles p on p.id = o
              where p.id is null or not p.active or p.role::text <> 'manager') then
    raise exception 'only managers can be in charge of a task';
  end if;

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

-- Reassigning from the old one-person control now means "only this person".
create or replace function public.assign_task(p_task uuid, p_user uuid)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.tasks where id = p_task and deleted_at is null) then
    raise exception 'Task not found';
  end if;
  perform public.set_task_team(p_task, case when p_user is null then '{}'::uuid[] else array[p_user] end,
                               array(select user_id from public.task_team where task_id = p_task and role = 'owner'));
end $$;

-- ---------------------------------------------------------------------
--  Doing the work: any doer may move it, say "Got it", hand in, ask for time
-- ---------------------------------------------------------------------
create or replace function public.task_status_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if auth.uid() is not null and not (public.can_manage_task_row(old)
       or public.is_doer(old.id) or public.is_owner(old.id)) then
    raise exception 'only the assignee can move this task';
  end if;
  if new.status in ('in_review','done') then
    foreach k in array old.required_deliverables loop
      if not exists (select 1 from public.task_deliverables d where d.task_id = old.id and d.kind = k) then
        raise exception 'missing: %', k;
      end if;
    end loop;
  end if;
  return new;
end $$;

create or replace function public.request_extension(p_task uuid, p_new_due timestamptz, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.tasks; v_id uuid;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found or not public.is_doer(p_task) then
    raise exception 'only the assignee can ask for more time';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'COMMENT_REQUIRED'; end if;
  insert into public.extension_requests (task_id, requested_by, new_due_at, reason)
  values (p_task, auth.uid(), p_new_due, p_reason) returning id into v_id;
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (p_task, t.project_id, auth.uid(), 'extension_asked', p_new_due::text);
  return v_id;
end $$;

create or replace function public.acknowledge_task(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_doer(p_task) then raise exception 'only the assignee can confirm'; end if;
  perform set_config('cvi.ack', '1', true);
  update public.tasks set acknowledged_at = coalesce(acknowledged_at, now())
   where id = p_task and deleted_at is null;
  if not found then raise exception 'only the assignee can confirm'; end if;
  perform set_config('cvi.ack', '', true);
end $$;

drop policy del_insert on public.task_deliverables;
create policy del_insert on public.task_deliverables for insert to authenticated
  with check (created_by = auth.uid() and public.task_is_live(task_id) and public.is_doer(task_id));

-- File types are task details: only the giver or top level changes them.
create or replace function public.task_detail_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.acknowledged_at is distinct from old.acknowledged_at
     and new.acknowledged_at is not null and coalesce(current_setting('cvi.ack', true), '') <> '1' then
    raise exception 'acknowledged only via Got it';
  end if;
  if auth.uid() is not null and not public.can_manage_task_row(old) then
    if new.due_at is distinct from old.due_at then
      raise exception 'ask for an extension';
    end if;
    if (new.assignee_id, new.given_by, new.required_deliverables, new.required_file_types)
       is distinct from (old.assignee_id, old.given_by, old.required_deliverables, old.required_file_types) then
      raise exception 'Only the task owner or a manager can edit task details';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
--  Approving: the reviewer, either person in charge, or the giver
-- ---------------------------------------------------------------------
create or replace function public.review_task(p_task uuid, p_decision public.review_decision, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found then raise exception 'Task not found'; end if;
  if auth.uid() is null or not (public.is_owner(p_task) or public.can_manage_task_row(t)) then
    raise exception 'Only the reviewer or a manager can review this task';
  end if;
  if p_decision = 'changes_requested' and coalesce(trim(p_comment), '') = '' then
    raise exception 'COMMENT_REQUIRED';
  end if;
  insert into public.reviews (task_id, reviewer_id, decision, comment)
  values (p_task, auth.uid(), p_decision, p_comment);
  if coalesce(trim(p_comment), '') <> '' then
    insert into public.comments (task_id, author_id, body) values (p_task, auth.uid(), p_comment);
  end if;
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (p_task, t.project_id, auth.uid(), 'reviewed', p_decision::text);
  update public.tasks
     set status = case p_decision when 'approved' then 'done'::public.task_status
                                  else 'in_progress'::public.task_status end
   where id = p_task;
end $$;

-- Same as 0009, with "reviewer" widened to anyone in charge.
create or replace function public.task_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_col public.board_columns;
  v_manager boolean;
  v_restore boolean;
begin
  new.updated_at := now();

  -- Reviewer defaults to the creator.
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    if new.approval_required and new.reviewer_id is null then
      new.reviewer_id := new.created_by;
    end if;
    if new.department_id is null and new.project_id is not null then
      select department_id into new.department_id from public.projects where id = new.project_id;
    end if;
    -- A personal task stays visible to the creator's department manager.
    if new.department_id is null then
      select department_id into new.department_id from public.profiles where id = new.created_by;
    end if;
  end if;

  -- Column <-> status stay in step.
  if new.project_id is null then
    new.column_id := null;
  elsif tg_op = 'INSERT' or new.column_id is distinct from old.column_id
        or new.project_id is distinct from old.project_id then
    if new.column_id is not null then
      select * into v_col from public.board_columns where id = new.column_id;
      if v_col.project_id is distinct from new.project_id then
        raise exception 'Column belongs to another project';
      end if;
      new.status := v_col.status;
    end if;
  end if;
  if new.project_id is not null and (new.column_id is null
     or (tg_op = 'UPDATE' and new.status is distinct from old.status
         and new.column_id is not distinct from old.column_id)) then
    select id into new.column_id from public.board_columns
     where project_id = new.project_id and status = new.status and is_core;
  end if;
  if new.phase_id is not null and not exists (
       select 1 from public.project_phases where id = new.phase_id and project_id = new.project_id) then
    new.phase_id := null;
  end if;

  if tg_op = 'UPDATE' and auth.uid() is not null then
    v_manager := public.can_manage_task_row(old);
    -- Any manager who can see a trashed task may bring it back.
    v_restore := public.is_manager_any() and old.deleted_at is not null and new.deleted_at is null;

    -- People who only work the task may move it and nothing else.
    if not v_manager then
      if (new.title, new.description, new.priority, new.project_id, new.phase_id, new.department_id,
          new.parent_id, new.reviewer_id, new.approval_required, new.start_date, new.due_date,
          new.estimate_hours, new.tags, new.created_by, case when v_restore then old.deleted_at else new.deleted_at end)
         is distinct from
         (old.title, old.description, old.priority, old.project_id, old.phase_id, old.department_id,
          old.parent_id, old.reviewer_id, old.approval_required, old.start_date, old.due_date,
          old.estimate_hours, old.tags, old.created_by, old.deleted_at) then
        raise exception 'Only the task owner or a manager can edit task details';
      end if;
    end if;

    if new.status is distinct from old.status then
      -- Sending for review needs the required checklist (and proofs) done.
      if new.status in ('in_review','done') and exists (
           select 1 from public.checklist_items c
           where c.task_id = new.id and c.required
             and (not c.done or (c.needs_proof and c.proof_path is null))) then
        raise exception 'CHECKLIST_INCOMPLETE';
      end if;
      -- With approval on, only someone in charge or a manager closes the task.
      if new.status = 'done' and old.approval_required
         and not (v_manager or public.is_owner(old.id)) then
        raise exception 'NEEDS_APPROVAL';
      end if;
    end if;
  end if;

  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
--  Notifications for the team
-- ---------------------------------------------------------------------
-- Joining a task: doers get "assigned", people in charge get "tagged".
-- The first doer is already told by tasks_notify_assigned.
create or replace function public.notify_task_team()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from coalesce(auth.uid(), new.added_by)
     and not exists (select 1 from public.tasks t where t.id = new.task_id and t.assignee_id = new.user_id) then
    perform public.notify(new.user_id, case new.role when 'doer' then 'assigned' else 'tagged' end, new.task_id);
  end if;
  if new.role = 'doer' then
    update public.profiles set free_since = null where id = new.user_id and free_since is not null;
  end if;
  return new;
end $$;
create trigger task_team_notify after insert on public.task_team
  for each row execute function public.notify_task_team();

-- Approved / sent back: every doer hears it.
create or replace function public.notify_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select distinct user_id from public.task_team where task_id = new.task_id and role = 'doer'
           union select assignee_id from public.tasks where id = new.task_id and assignee_id is not null loop
    if r.user_id is distinct from new.reviewer_id then
      perform public.notify(r.user_id, case new.decision when 'approved' then 'approved' else 'returned' end, new.task_id, new.comment);
    end if;
  end loop;
  return new;
end $$;

-- ---------------------------------------------------------------------
--  Free people and reminders count every doer
-- ---------------------------------------------------------------------
create or replace function public.has_open_work(p_user uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tasks t
     where t.deleted_at is null and t.status <> 'done' and not public.in_closed_round(t.round_id)
       and (t.due_at is null or t.due_at <= p_at + interval '2 days')
       and (t.assignee_id = p_user
            or exists (select 1 from public.task_team m where m.task_id = t.id and m.user_id = p_user and m.role = 'doer')))
$$;

create or replace function public.free_people(p_at timestamptz default now())
returns table (profile_id uuid, reason text)
language sql stable security definer set search_path = public as $$
  select p.id, case when p.free_since is not null then 'asked' else 'no_tasks' end
    from public.profiles p
   where public.is_manager_any()
     and p.active and p.role::text in ('manager','member')
     and (p.free_since is not null or not public.has_open_work(p.id, p_at))
   order by p.full_name
$$;

create or replace function public.due_reminders(p_at timestamptz)
returns table (user_id uuid, task_id uuid, kind text)
language sql stable security definer set search_path = public as $$
  with clock as (
    select (p_at at time zone 'Asia/Baghdad')::date as d,
           (p_at at time zone 'Asia/Baghdad')::time >= time '08:00' as morning
  ), t as (
    select x.id, x.assignee_id, x.given_by, x.due_at, (x.due_at at time zone 'Asia/Baghdad')::date as due_d
      from public.tasks x
     where x.deleted_at is null and x.status <> 'done' and x.assignee_id is not null and x.due_at is not null and not public.in_closed_round(x.round_id)
  ), r as (
    -- Day before, at 08:00. A Saturday deadline is reminded on Thursday (Friday is off).
    select t.id, 'day_before' as kind, false as to_giver from t, clock c
     where c.morning and (t.due_d = c.d + 1 or (extract(dow from c.d) = 4 and t.due_d = c.d + 2))
    union all
    select t.id, 'hour_before', false from t where t.due_at - interval '1 hour' <= p_at and p_at < t.due_at
    union all
    -- At the deadline; one that fell on Friday is sent Saturday 08:00.
    select t.id, 'at_deadline', true from t, clock c
     where t.due_at <= p_at and (t.due_d = c.d or (t.due_d = c.d - 1 and extract(dow from t.due_d) = 5 and c.morning))
    union all
    select t.id, 'late_daily', true from t, clock c where c.morning and t.due_d < c.d
  )
  select u.user_id, r.id, r.kind
    from r join t on t.id = r.id, clock c,
         lateral (select t.assignee_id as user_id
                  union select m.user_id from public.task_team m where m.task_id = t.id and m.role = 'doer'
                  union select t.given_by where r.to_giver
                    and t.given_by is distinct from t.assignee_id
                    and not exists (select 1 from public.task_team m where m.task_id = t.id and m.role = 'doer' and m.user_id = t.given_by)) u
   where extract(dow from c.d) <> 5 and u.user_id is not null
$$;

create or replace function public.queue_reminders(p_at timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d date := (p_at at time zone 'Asia/Baghdad')::date;
  v_morning boolean := (p_at at time zone 'Asia/Baghdad')::time >= time '08:00';
  v_n int := 0;
  r record;
  v_label uuid;
  v_late int; v_today int; v_free int;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admin only'; end if;
  if extract(dow from v_d) = 5 then return 0; end if;

  for r in
    select d.user_id, d.task_id, d.kind,
           d.task_id::text || '@' || case when d.kind = 'late_daily' then v_d::text
                                          else ((t.due_at at time zone 'Asia/Baghdad')::date)::text end as ref
      from public.due_reminders(p_at) d join public.tasks t on t.id = d.task_id
  loop
    insert into public.reminders_sent (user_id, kind, ref) values (r.user_id, r.kind, r.ref) on conflict do nothing;
    if found then perform public.notify(r.user_id, r.kind, r.task_id); v_n := v_n + 1; end if;
  end loop;

  if v_morning then
    -- Morning summary: whole office for admin and top manager, their team for a lower manager.
    for r in select id, role::text as role from public.profiles where active and role::text in ('admin','top_manager','manager') loop
      insert into public.reminders_sent (user_id, kind, ref) values (r.id, 'morning', v_d::text) on conflict do nothing;
      if not found then continue; end if;
      v_label := case when r.role = 'manager' then (select id from public.labels where manager_id = r.id order by position limit 1) end;
      with scope as (
        select x.* from public.tasks x
         where x.deleted_at is null and x.status <> 'done' and not public.in_closed_round(x.round_id)
           and (r.role <> 'manager'
                or exists (select 1 from public.task_labels tl where tl.task_id = x.id and tl.label_id = v_label)
                or exists (select 1 from public.task_team m join public.profile_labels pl on pl.profile_id = m.user_id
                            where m.task_id = x.id and m.role = 'doer' and pl.label_id = v_label)
                or exists (select 1 from public.profile_labels pl where pl.profile_id = x.assignee_id and pl.label_id = v_label)
                or exists (select 1 from public.task_team m where m.task_id = x.id and m.role = 'owner' and m.user_id = r.id)
                or x.given_by = r.id))
      select count(*) filter (where due_at < p_at),
             count(*) filter (where (due_at at time zone 'Asia/Baghdad')::date = v_d and due_at >= p_at)
        into v_late, v_today from scope;
      select count(*) into v_free from public.profiles p
       where p.active and p.role::text in ('manager','member')
         and (r.role <> 'manager' or exists (select 1 from public.profile_labels pl where pl.profile_id = p.id and pl.label_id = v_label))
         and (p.free_since is not null or not public.has_open_work(p.id, p_at));
      perform public.notify(r.id, 'morning', null, v_late || '|' || v_today || '|' || v_free, null, '/summary');
      v_n := v_n + 1;
    end loop;

    -- Monthly reminder to download the Excel backup (Supabase Free keeps no backups).
    if extract(day from v_d) = 1 then
      for r in select id from public.profiles where active and role::text = 'admin' loop
        insert into public.reminders_sent (user_id, kind, ref) values (r.id, 'backup', to_char(v_d, 'YYYY-MM')) on conflict do nothing;
        if found then perform public.notify(r.id, 'backup', null, null, null, '/people'); v_n := v_n + 1; end if;
      end loop;
    end if;
  end if;
  return v_n;
end $$;

-- Summary: each late / due / not-opened task lists all its doers.
create or replace function public.office_summary(p_label uuid default null, p_at timestamptz default now())
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_today date := (p_at at time zone 'Asia/Baghdad')::date;
  v_yday  date := v_today - 1;
  v_out   jsonb;
begin
  with t as (
    select x.*,
           coalesce((select jsonb_agg(m.user_id order by m.created_at) from public.task_team m
                      where m.task_id = x.id and m.role = 'doer'),
                    case when x.assignee_id is null then '[]'::jsonb else jsonb_build_array(x.assignee_id) end) as doers
      from public.tasks x
     where x.deleted_at is null and not public.in_closed_round(x.round_id)
       and (p_label is null
            or exists (select 1 from public.task_labels tl where tl.task_id = x.id and tl.label_id = p_label)
            or exists (select 1 from public.profile_labels pl where pl.profile_id = x.assignee_id and pl.label_id = p_label)
            or exists (select 1 from public.task_team m join public.profile_labels pl on pl.profile_id = m.user_id
                        where m.task_id = x.id and m.role = 'doer' and pl.label_id = p_label))
  ), open_t as (
    select * from t where status <> 'done'
  )
  select jsonb_build_object(
    'late', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'assignee_id', assignee_id, 'doers', doers, 'project_id', project_id,
               'due_at', due_at, 'days_late', v_today - (due_at at time zone 'Asia/Baghdad')::date) order by due_at)
        from open_t where due_at < p_at), '[]'::jsonb),
    'due_soon', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'assignee_id', assignee_id, 'doers', doers, 'project_id', project_id, 'due_at', due_at) order by due_at)
        from open_t where due_at >= p_at and (due_at at time zone 'Asia/Baghdad')::date <= v_today + 1), '[]'::jsonb),
    'free', coalesce((
      select jsonb_agg(jsonb_build_object('profile_id', f.profile_id, 'reason', f.reason))
        from public.free_people(p_at) f
       where p_label is null or exists (select 1 from public.profile_labels pl where pl.profile_id = f.profile_id and pl.label_id = p_label)), '[]'::jsonb),
    'not_opened', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'assignee_id', assignee_id, 'doers', doers, 'given_by', given_by, 'due_at', due_at) order by created_at)
        from open_t where assignee_id is not null and acknowledged_at is null and assignee_id is distinct from given_by), '[]'::jsonb),
    'open_requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'from_id', r.from_id, 'to_id', r.to_id, 'needed_by', r.needed_by) order by r.needed_by)
        from public.requests r where r.status = 'open'), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
               'done', (select count(*) from t where t.project_id = p.id and t.status = 'done'),
               'total', (select count(*) from t where t.project_id = p.id),
               'stalled', p.id in (select public.stalled_projects())) order by p.name)
        from public.projects p where p.status = 'active' and p.deleted_at is null), '[]'::jsonb),
    'yesterday', jsonb_build_object(
      'assigned', (select count(*) from public.activity_log a join t on t.id = a.task_id
                    where a.action = 'assigned' and (a.created_at at time zone 'Asia/Baghdad')::date = v_yday),
      'finished', (select count(*) from t where status = 'done' and (completed_at at time zone 'Asia/Baghdad')::date = v_yday),
      'late',     (select count(*) from t where (due_at at time zone 'Asia/Baghdad')::date = v_yday
                    and (completed_at is null or completed_at > due_at)))
  ) into v_out;
  return v_out;
end $$;

-- ---------------------------------------------------------------------
--  Row Level Security and permissions
-- ---------------------------------------------------------------------
alter table public.task_team enable row level security;
create policy team_read on public.task_team for select to authenticated using (public.can_see_task(task_id));
-- Written only through set_task_team / the sync trigger (security definer).
grant select on public.task_team to authenticated;

-- Live updates (safe to run twice; does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_team') then
    execute 'alter publication ' || 'supabase_realtime add table public.task_team';
  end if;
end $$;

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
  public.accept_request(uuid), public.decline_request(uuid, text),
  public.close_project(uuid, text), public.undo_close_project(uuid), public.reopen_project(uuid),
  public.pause_project(uuid, text), public.resume_project(uuid), public.stalled_projects(),
  public.office_summary(uuid, timestamptz),
  public.save_push_subscription(text, text, text, text), public.delete_push_subscription(text),
  public.update_my_settings(text, text, text), public.admin_set_password(uuid, text)
to authenticated;
