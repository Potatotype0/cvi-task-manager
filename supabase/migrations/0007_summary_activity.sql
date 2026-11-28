-- =====================================================================
--  CVI Tasks v0.1 — the summary page and morning summary.
--
--  office_summary runs as the caller (security invoker), so row-level
--  security keeps a lower manager to the tasks they can see. An optional
--  team label narrows it to tasks carrying that label or given to people
--  who carry it. Days are Baghdad calendar days.
-- =====================================================================

create or replace function public.office_summary(p_label uuid default null, p_at timestamptz default now())
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_today date := (p_at at time zone 'Asia/Baghdad')::date;
  v_yday  date := v_today - 1;
  v_out   jsonb;
begin
  with t as (
    select x.* from public.tasks x
     where x.deleted_at is null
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

grant execute on function public.office_summary(uuid, timestamptz) to authenticated;
