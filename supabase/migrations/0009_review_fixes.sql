-- =====================================================================
--  CVI Tasks v0.1 — fixes from the final review (all pinned by tests in
--  tests/db/review_fixes.test.ts).
--
--  1. Internal functions are no longer callable by the public (anon) key
--     or by members; only the calls the app makes stay open.
--  2. Open tasks left in a closed round stop reminding, stop counting as
--     late and stop keeping their person from showing as free.
--  3. "Got it" changes only through acknowledge_task; round_id follows the
--     project and can't be moved by hand.
--  4. A trashed task refuses checklist ticks, hand-ins, files and comments.
--  5. Any manager who can see a trashed task can restore it.
-- =====================================================================

-- ---------------------------------------------------------------------
--  Helpers
-- ---------------------------------------------------------------------
create or replace function public.in_closed_round(p_round uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_rounds where id = p_round and closed_at is not null)
$$;

create or replace function public.task_is_live(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tasks where id = p_task and deleted_at is null)
$$;

-- 2. Closed rounds don't count as work.
create or replace function public.free_people(p_at timestamptz default now())
returns table (profile_id uuid, reason text)
language sql stable security definer set search_path = public as $$
  select p.id, case when p.free_since is not null then 'asked' else 'no_tasks' end
    from public.profiles p
   where public.is_manager_any()
     and p.active and p.role::text in ('manager','member')
     and (p.free_since is not null or not exists (
           select 1 from public.tasks t
            where t.assignee_id = p.id and t.deleted_at is null and t.status <> 'done' and not public.in_closed_round(t.round_id)
              and (t.due_at is null or t.due_at <= p_at + interval '2 days')))
   order by p.full_name
$$;
create or replace function public.office_summary(p_label uuid default null, p_at timestamptz default now())
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_today date := (p_at at time zone 'Asia/Baghdad')::date;
  v_yday  date := v_today - 1;
  v_out   jsonb;
begin
  with t as (
    select x.* from public.tasks x
     where x.deleted_at is null and not public.in_closed_round(x.round_id)
       and (p_label is null
            or exists (select 1 from public.task_labels tl where tl.task_id = x.id and tl.label_id = p_label)
            or exists (select 1 from public.profile_labels pl where pl.profile_id = x.assignee_id and pl.label_id = p_label))
  ), open_t as (
    select * from t where status <> 'done'
  )
  select jsonb_build_object(
    'late', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'assignee_id', assignee_id, 'project_id', project_id,
               'due_at', due_at, 'days_late', v_today - (due_at at time zone 'Asia/Baghdad')::date) order by due_at)
        from open_t where due_at < p_at), '[]'::jsonb),
    'due_soon', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'assignee_id', assignee_id, 'project_id', project_id, 'due_at', due_at) order by due_at)
        from open_t where due_at >= p_at and (due_at at time zone 'Asia/Baghdad')::date <= v_today + 1), '[]'::jsonb),
    'free', coalesce((
      select jsonb_agg(jsonb_build_object('profile_id', f.profile_id, 'reason', f.reason))
        from public.free_people(p_at) f
       where p_label is null or exists (select 1 from public.profile_labels pl where pl.profile_id = f.profile_id and pl.label_id = p_label)), '[]'::jsonb),
    'not_opened', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'assignee_id', assignee_id, 'given_by', given_by, 'due_at', due_at) order by created_at)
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
                  union select t.given_by where r.to_giver and t.given_by is distinct from t.assignee_id) u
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
                or exists (select 1 from public.profile_labels pl where pl.profile_id = x.assignee_id and pl.label_id = v_label)
                or x.given_by = r.id))
      select count(*) filter (where due_at < p_at),
             count(*) filter (where (due_at at time zone 'Asia/Baghdad')::date = v_d and due_at >= p_at)
        into v_late, v_today from scope;
      select count(*) into v_free from public.profiles p
       where p.active and p.role::text in ('manager','member')
         and (r.role <> 'manager' or exists (select 1 from public.profile_labels pl where pl.profile_id = p.id and pl.label_id = v_label))
         and (p.free_since is not null or not exists (
               select 1 from public.tasks t where t.assignee_id = p.id and t.deleted_at is null and t.status <> 'done' and not public.in_closed_round(t.round_id)
                 and (t.due_at is null or t.due_at <= p_at + interval '2 days')));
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

-- 3. "Got it" and rounds.
create or replace function public.task_detail_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- "Got it" only through acknowledge_task, for everyone.
  if auth.uid() is not null and new.acknowledged_at is distinct from old.acknowledged_at
     and new.acknowledged_at is not null and coalesce(current_setting('cvi.ack', true), '') <> '1' then
    raise exception 'acknowledged only via Got it';
  end if;
  if auth.uid() is not null and not public.can_manage_task_row(old) then
    if new.due_at is distinct from old.due_at then
      raise exception 'ask for an extension';
    end if;
    if (new.assignee_id, new.given_by, new.required_deliverables)
       is distinct from (old.assignee_id, old.given_by, old.required_deliverables) then
      raise exception 'Only the task owner or a manager can edit task details';
    end if;
  end if;
  return new;
end $$;
create or replace function public.acknowledge_task(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('cvi.ack', '1', true);
  update public.tasks set acknowledged_at = coalesce(acknowledged_at, now())
   where id = p_task and assignee_id = auth.uid() and deleted_at is null;
  if not found then raise exception 'only the assignee can confirm'; end if;
  perform set_config('cvi.ack', '', true);
end $$;
create or replace function public.task_round_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_closed timestamptz;
begin
  if tg_op = 'UPDATE' and old.round_id is not null and auth.uid() is not null then
    select closed_at into v_closed from public.project_rounds where id = old.round_id;
    if v_closed is not null then raise exception 'ROUND_CLOSED'; end if;
  end if;
  if new.project_id is null then
    new.round_id := null;
  elsif tg_op = 'UPDATE' and new.project_id is not distinct from old.project_id then
    new.round_id := old.round_id;   -- follows the project, never moved by hand
  elsif tg_op = 'INSERT' or new.project_id is distinct from old.project_id then
    select id, closed_at into new.round_id, v_closed from public.project_rounds
     where project_id = new.project_id order by number desc limit 1;
    if v_closed is not null and auth.uid() is not null then raise exception 'ROUND_CLOSED'; end if;
  end if;
  return new;
end $$;

-- 5. Restore from the trash.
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
      -- With approval on, only the reviewer or a manager closes the task.
      if new.status = 'done' and old.approval_required
         and not (v_manager or old.reviewer_id = auth.uid()) then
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

-- 1. Null-safe permission checks.
create or replace function public.review_task(p_task uuid, p_decision public.review_decision, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found then raise exception 'Task not found'; end if;
  if auth.uid() is null or not (t.reviewer_id is not distinct from auth.uid() or public.can_manage_task_row(t)) then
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
create or replace function public.accept_request(p_request uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.requests; v_task uuid;
begin
  select * into r from public.requests where id = p_request and status = 'open';
  if not found or auth.uid() is null or r.to_id is distinct from auth.uid() then raise exception 'only the receiver can answer this request'; end if;
  insert into public.tasks (title, created_by, assignee_id, due_at, approval_required)
  values (r.title, r.from_id, r.to_id, r.needed_by, false)
  returning id into v_task;
  if coalesce(trim(r.note), '') <> '' or coalesce(trim(r.link), '') <> '' then
    insert into public.comments (task_id, author_id, body)
    values (v_task, r.from_id, concat_ws(E'\n', nullif(trim(r.note), ''), nullif(trim(r.link), '')));
  end if;
  update public.requests set status = 'accepted', task_id = v_task, answered_at = now() where id = p_request;
  return v_task;
end $$;

-- 4. A trashed task takes no more work.
drop policy chk_update on public.checklist_items;
create policy chk_update on public.checklist_items for update to authenticated
  using (public.can_see_task(task_id) and public.task_is_live(task_id));
drop policy att_insert on public.attachments;
create policy att_insert on public.attachments for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_see_task(task_id) and public.task_is_live(task_id));
drop policy del_insert on public.task_deliverables;
create policy del_insert on public.task_deliverables for insert to authenticated
  with check (created_by = auth.uid() and public.task_is_live(task_id)
              and exists (select 1 from public.tasks t where t.id = task_id and t.assignee_id = auth.uid()));
drop policy com_insert on public.comments;
create policy com_insert on public.comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_see_task(task_id) and public.task_is_live(task_id));
drop policy task_files_write on storage.objects;
create policy task_files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'task-files' and public.can_see_task(((storage.foldername(name))[1])::uuid)
              and public.task_is_live(((storage.foldername(name))[1])::uuid));

-- ---------------------------------------------------------------------
--  1. Who may call which function
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
-- Supabase's own default grant for functions created by postgres (seen live on staging 2026-11-28).
alter default privileges for role postgres in schema public revoke execute on functions from public, anon;

-- Used inside row-level security policies (they run as the signed-in person).
grant execute on function
  public.my_role(), public.my_dept(), public.is_admin(), public.is_staff_manager(), public.is_top(), public.is_manager_any(),
  public.can_see_task_row(public.tasks), public.can_see_task(uuid), public.can_manage_task_row(public.tasks),
  public.can_manage_task(uuid), public.can_see_project(uuid), public.manages_project(uuid),
  public.in_closed_round(uuid), public.task_is_live(uuid)
to authenticated;

-- The calls the app makes.
grant execute on function
  public.assign_task(uuid, uuid), public.tag_person(uuid, uuid), public.untag_person(uuid, uuid),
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
-- Everything else (notify, notify_event, project_log, require_project_manager, due_reminders,
-- queue_reminders, purge_trash, trigger functions) runs only from the database itself or pg_cron.
