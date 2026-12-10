-- ============================================================================
--  0028 — the weekly report, for managers: only the work that moved.
--
--  Same function and numbers as 0012 (the Thursday push and the WhatsApp text
--  keep working), plus the lists a manager acts on:
--    decide      late tasks, tasks waiting for review, open extension requests
--    done_list   what was finished this week (who, on time or not)
--    next_list   what is due next week (Saturday–Thursday after this one)
--    projects    only projects with work: something finished this week or open
--                tasks in a live round (no more 0/0 rows for every project)
--  Each task carries its title, project, the people doing it and its dates.
--  No ranking or comparison between people.
-- ============================================================================

-- The people doing a task, as one line ("Zaid Ali، Noor Abbas").
create or replace function public.doer_names(p_task uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select string_agg(p.full_name, '، ' order by p.full_name)
       from public.task_team m join public.profiles p on p.id = m.user_id
      where m.task_id = p_task and m.role = 'doer'),
    (select p.full_name from public.tasks t join public.profiles p on p.id = t.assignee_id where t.id = p_task))
$$;
revoke all on function public.doer_names(uuid) from public, anon;
grant execute on function public.doer_names(uuid) to authenticated;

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
    select x.*, p.name as project_name, public.in_closed_round(x.round_id) as closed
      from public.tasks x left join public.projects p on p.id = x.project_id
     where x.deleted_at is null and x.parent_id is null
  ),
  live as (select * from t where status <> 'done' and not closed)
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

    -- What needs a manager: late, waiting for review, asking for more time.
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

    -- What was finished, newest first.
    'done_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'project', project_name,
               'who', public.doer_names(id), 'completed_at', completed_at,
               'on_time', due_at is null or completed_at <= due_at) order by completed_at desc)
        from (select * from t where completed_at >= v_from and completed_at < v_to order by completed_at desc limit 60) s), '[]'::jsonb),

    -- Due next week.
    'next_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'project', project_name,
               'who', public.doer_names(id), 'due_at', due_at) order by due_at)
        from (select * from live where due_at >= v_to and due_at < v_next order by due_at limit 60) s), '[]'::jsonb),

    'projects_closed', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'round', r.number) order by r.closed_at)
        from public.project_rounds r join public.projects p on p.id = r.project_id
       where r.closed_at >= v_from and r.closed_at < v_to and p.deleted_at is null), '[]'::jsonb),

    -- Only projects with work this week; busiest (late first) on top.
    'projects', coalesce((
      select jsonb_agg(x order by (x->>'late')::int desc, (x->>'done_this_week')::int desc, x->>'name') from (
        select jsonb_build_object('id', p.id, 'name', p.name,
                 'done',  (select count(*) from t where t.project_id = p.id and t.status = 'done' and not t.closed),
                 'total', (select count(*) from t where t.project_id = p.id and not t.closed),
                 'open',  (select count(*) from live l where l.project_id = p.id),
                 'done_this_week', (select count(*) from t where t.project_id = p.id and completed_at >= v_from and completed_at < v_to),
                 'late',  (select count(*) from live l where l.project_id = p.id and l.due_at < p_at),
                 'paused', p.paused_at is not null and p.resumed_at is null) as x
          from public.projects p
         where p.status = 'active' and p.deleted_at is null and p.archived_at is null
           and (exists (select 1 from live l where l.project_id = p.id)
                or exists (select 1 from t where t.project_id = p.id and completed_at >= v_from and completed_at < v_to))) s), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
