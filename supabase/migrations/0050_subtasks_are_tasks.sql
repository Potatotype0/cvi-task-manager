-- =====================================================================
--  0050 — Sub-tasks are gone from the app; the old ones are normal tasks  (2026-12-24)
--
--  1. Deleting a task for good no longer takes its old sub-tasks with it: they
--     stay, as tasks of their own.
--  2. The project numbers, the daily summary and the weekly report count them.
--
--  Changes rules only. No task is deleted or changed. Safe to run again.
-- =====================================================================

-- 1. ------------------------------------------------------------------
alter table public.tasks drop constraint if exists tasks_parent_id_fkey;
alter table public.tasks add constraint tasks_parent_id_fkey
  foreign key (parent_id) references public.tasks(id) on delete set null;

create or replace function public.delete_forever(p_tasks uuid[], p_projects uuid[])
returns text[]
language plpgsql security definer set search_path = public as $$
declare
  v_ids   uuid[];
  v_paths text[];
begin
  if not public.can_delete_forever() then
    raise exception 'Only the admin or the top manager can delete for good' using errcode = '42501';
  end if;

  -- Trashed tasks asked for and every task of the trashed projects asked for.
  with pick as (
    select t.id from public.tasks t
     where t.deleted_at is not null and t.id = any(coalesce(p_tasks, '{}'))
    union
    select t.id from public.tasks t join public.projects p on p.id = t.project_id
     where p.deleted_at is not null and p.id = any(coalesce(p_projects, '{}'))
  )
  select coalesce(array_agg(id), '{}') into v_ids from pick;

  select coalesce(array_agg(a.path), '{}') into v_paths
    from public.attachments a where a.task_id = any(v_ids);

  delete from public.tasks where id = any(v_ids);
  delete from public.projects where deleted_at is not null and id = any(coalesce(p_projects, '{}'));
  return v_paths;
end $$;
revoke all on function public.delete_forever(uuid[], uuid[]) from public, anon;
grant execute on function public.delete_forever(uuid[], uuid[]) to authenticated;

-- 2. ------------------------------------------------------------------
create or replace function public.project_task_counts()
returns table (project_id uuid, total int, done int, late int, last_change timestamptz)
language sql stable security invoker set search_path = public as $$
  select t.project_id,
         count(*)::int,
         count(*) filter (where t.status = 'done')::int,
         count(*) filter (where t.status <> 'done' and t.due_at <= now())::int,
         max(t.updated_at)
    from public.tasks t
   where t.project_id is not null and t.deleted_at is null
   group by t.project_id
$$;

create or replace function public.office_summary(p_label uuid default null, p_at timestamptz default now())
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_today date := (p_at at time zone 'Asia/Baghdad')::date;
  v_yday  date := case when extract(dow from (p_at at time zone 'Asia/Baghdad')::date) = 6
                       then (p_at at time zone 'Asia/Baghdad')::date - 2
                       else (p_at at time zone 'Asia/Baghdad')::date - 1 end;
  v_yfrom timestamptz;
  v_yto   timestamptz;
  v_out   jsonb;
begin
  v_yfrom := (v_yday::timestamp) at time zone 'Asia/Baghdad';
  v_yto   := ((v_yday + 1)::timestamp) at time zone 'Asia/Baghdad';
  with t as (
    select x.*
      from public.tasks x
      left join public.project_rounds r on r.id = x.round_id
     where x.deleted_at is null and r.closed_at is null
       and (p_label is null
            or exists (select 1 from public.task_labels tl where tl.task_id = x.id and tl.label_id = p_label)
            or exists (select 1 from public.profile_labels pl where pl.profile_id = x.assignee_id and pl.label_id = p_label)
            or exists (select 1 from public.task_team m join public.profile_labels pl on pl.profile_id = m.user_id
                        where m.task_id = x.id and m.role = 'doer' and pl.label_id = p_label))
  ), with_doers as (
    -- Only the tasks the summary can show: open ones, and those given or finished yesterday.
    select t.*,
           coalesce((select jsonb_agg(m.user_id order by m.created_at) from public.task_team m
                      where m.task_id = t.id and m.role = 'doer'),
                    case when t.assignee_id is null then '[]'::jsonb else jsonb_build_array(t.assignee_id) end) as doers
      from t
     where t.status <> 'done'
        or (t.created_at >= v_yfrom and t.created_at < v_yto)
        or (t.completed_at >= v_yfrom and t.completed_at < v_yto)
  ), open_t as (
    select * from with_doers where status <> 'done'
  ), people as (
    select p.id, p.full_name, p.free_since
      from public.profiles p
     where p.active and p.role::text in ('manager','member') and public.is_manager_any()
       and (p_label is null or exists (select 1 from public.profile_labels pl where pl.profile_id = p.id and pl.label_id = p_label))
  ), per_project as (
    select project_id,
           count(*) filter (where status = 'done') as done,
           count(*) as total,
           count(*) filter (where status <> 'done' and due_at < p_at) as late
      from t where project_id is not null group by project_id
  ), stalled as (
    select s as id from public.stalled_projects() s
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
    'workload', coalesce((
      select jsonb_agg(jsonb_build_object(
               'profile_id', pe.id,
               'open', (select count(*) from open_t o where o.doers ? pe.id::text),
               'late', (select count(*) from open_t o where o.doers ? pe.id::text and o.due_at < p_at),
               'asked', pe.free_since is not null,
               'next', (select jsonb_build_object('id', o.id, 'title', o.title, 'due_at', o.due_at)
                          from open_t o where o.doers ? pe.id::text
                         order by o.due_at nulls last, o.created_at limit 1)) order by pe.full_name)
        from people pe), '[]'::jsonb),
    'given_yesterday', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'doers', doers, 'given_by', given_by, 'due_at', due_at) order by created_at)
        from with_doers where created_at >= v_yfrom and created_at < v_yto and jsonb_array_length(doers) > 0), '[]'::jsonb),
    'finished_yesterday', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'doers', doers) order by completed_at)
        from with_doers where status = 'done' and completed_at >= v_yfrom and completed_at < v_yto), '[]'::jsonb),
    'to_review', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'doers', doers, 'reviewer_id', reviewer_id) order by updated_at)
        from open_t where status = 'in_review'), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
               'done', coalesce(pp.done, 0), 'total', coalesce(pp.total, 0), 'late', coalesce(pp.late, 0),
               'stalled', exists (select 1 from stalled s where s.id = p.id)) order by p.name)
        from public.projects p left join per_project pp on pp.project_id = p.id
       where p.status = 'active' and p.deleted_at is null), '[]'::jsonb),
    'yesterday', jsonb_build_object(
      'assigned', (select count(*) from public.activity_log a join t on t.id = a.task_id
                    where a.action = 'assigned' and a.created_at >= v_yfrom and a.created_at < v_yto),
      'finished', (select count(*) from t where status = 'done' and completed_at >= v_yfrom and completed_at < v_yto),
      'late',     (select count(*) from t where due_at >= v_yfrom and due_at < v_yto
                    and (completed_at is null or completed_at > due_at)))
  ) into v_out;
  return v_out;
end $$;

create or replace function public.weekly_report(p_at timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day   date := (p_at at time zone 'Asia/Baghdad')::date;
  v_start date := v_day - ((extract(dow from v_day)::int - 6 + 7) % 7);   -- Saturday
  v_from  timestamptz := (v_start::timestamp) at time zone 'Asia/Baghdad';
  v_to    timestamptz := ((v_start + 7)::timestamp) at time zone 'Asia/Baghdad';
  v_next  timestamptz := ((v_start + 14)::timestamp) at time zone 'Asia/Baghdad';
  v_prev  timestamptz := ((v_start - 7)::timestamp) at time zone 'Asia/Baghdad';
  v_out   jsonb;
begin
  if not public.is_manager_any() then raise exception 'managers only'; end if;
  with t as (
    select x.*, p.name as project_name, r.closed_at is not null as closed
      from public.tasks x
      left join public.projects p on p.id = x.project_id
      left join public.project_rounds r on r.id = x.round_id
     where x.deleted_at is null
  ),
  live as (select * from t where status <> 'done' and not closed),
  per_project as (
    select project_id,
           count(*) filter (where status = 'done' and not closed) as done,
           count(*) filter (where not closed) as total,
           count(*) filter (where status <> 'done' and not closed) as open,
           count(*) filter (where completed_at >= v_from and completed_at < v_to) as done_this_week,
           count(*) filter (where status <> 'done' and not closed and due_at < p_at) as late
      from t where project_id is not null group by project_id
  )
  select jsonb_build_object(
    'week_start', v_start,
    'week_end',   v_start + 5,
    'finished',         (select count(*) from t where completed_at >= v_from and completed_at < v_to),
    'finished_on_time', (select count(*) from t where completed_at >= v_from and completed_at < v_to
                                                 and (due_at is null or completed_at <= due_at)),
    'finished_late',    (select count(*) from t where completed_at >= v_from and completed_at < v_to and completed_at > due_at),
    'new',              (select count(*) from t where created_at >= v_from and created_at < v_to),
    'open_now',         (select count(*) from live),
    'late_now',         (select count(*) from live where due_at < p_at),
    'waiting_now',      (select count(*) from live where status = 'in_review'),
    'next_week',        (select count(*) from live where due_at >= v_to and due_at < v_next),
    'extensions',       (select count(*) from public.extension_requests e where e.created_at >= v_from and e.created_at < v_to),
    'last_week', jsonb_build_object(
      'finished', (select count(*) from t where completed_at >= v_prev and completed_at < v_from),
      'new',      (select count(*) from t where created_at >= v_prev and created_at < v_from)),

    'late_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'project', project_name,
               'who', public.doer_names(id), 'due_at', due_at) order by due_at)
        from (select * from live where due_at < p_at order by due_at limit 40) s), '[]'::jsonb),
    'waiting_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'project', s.project_name,
               'who', public.doer_names(s.id), 'reviewer', r.full_name,
               'since', coalesce(s.handed_in_at, s.updated_at)) order by coalesce(s.handed_in_at, s.updated_at))
        from (select * from live where status = 'in_review' order by coalesce(handed_in_at, updated_at) limit 40) s
        left join public.profiles r on r.id = s.reviewer_id), '[]'::jsonb),
    'extension_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'project', l.project_name,
               'who', q.full_name, 'new_due_at', e.new_due_at, 'reason', e.reason) order by e.created_at)
        from public.extension_requests e
        join live l on l.id = e.task_id
        left join public.profiles q on q.id = e.requested_by
       where e.status = 'pending'), '[]'::jsonb),
    'done_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'project', project_name,
               'who', public.doer_names(id), 'completed_at', completed_at,
               'on_time', due_at is null or completed_at <= due_at) order by completed_at desc)
        from (select * from t where completed_at >= v_from and completed_at < v_to order by completed_at desc limit 60) s), '[]'::jsonb),
    'next_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'project', project_name,
               'who', public.doer_names(id), 'due_at', due_at) order by due_at)
        from (select * from live where due_at >= v_to and due_at < v_next order by due_at limit 60) s), '[]'::jsonb),
    'projects_closed', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'round', r.number) order by r.closed_at)
        from public.project_rounds r join public.projects p on p.id = r.project_id
       where r.closed_at >= v_from and r.closed_at < v_to and p.deleted_at is null), '[]'::jsonb),
    -- Only projects with work this week (open tasks or something finished); late first.
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'done', pp.done, 'total', pp.total, 'open', pp.open,
               'done_this_week', pp.done_this_week, 'late', pp.late,
               'paused', p.paused_at is not null and p.resumed_at is null)
             order by pp.late desc, pp.done_this_week desc, p.name)
        from public.projects p join per_project pp on pp.project_id = p.id
       where p.status = 'active' and p.deleted_at is null and p.archived_at is null
         and (pp.open > 0 or pp.done_this_week > 0)), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

notify pgrst, 'reload schema';
