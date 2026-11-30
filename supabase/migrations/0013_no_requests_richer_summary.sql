-- =====================================================================
--  0013 — Requests removed; the daily summary says who is on what  (2026-11-30)
--
--  * "Requests" (people asking each other for things) are deleted: the
--    table, its two functions and its notifications trigger.
--  * office_summary now also returns:
--      workload          one row per person: open tasks, late tasks, the
--                        next task and its deadline, and whether they asked
--                        for work ("I have no work")
--      given_yesterday   tasks created on the last work day
--      finished_yesterday  tasks finished on the last work day
--      to_review         work sent for approval and still waiting
--    "Yesterday" means the last work day (Friday is skipped).
-- =====================================================================

drop table if exists public.requests cascade;
drop function if exists public.notify_request();
drop function if exists public.accept_request(uuid);
drop function if exists public.decline_request(uuid, text);

create or replace function public.office_summary(p_label uuid default null, p_at timestamptz default now())
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_today date := (p_at at time zone 'Asia/Baghdad')::date;
  v_yday  date := case when extract(dow from (p_at at time zone 'Asia/Baghdad')::date) = 6
                       then (p_at at time zone 'Asia/Baghdad')::date - 2
                       else (p_at at time zone 'Asia/Baghdad')::date - 1 end;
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
  ), people as (
    select p.id, p.full_name, p.free_since
      from public.profiles p
     where p.active and p.role::text in ('manager','member') and public.is_manager_any()
       and (p_label is null or exists (select 1 from public.profile_labels pl where pl.profile_id = p.id and pl.label_id = p_label))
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
        from t where parent_id is null and (created_at at time zone 'Asia/Baghdad')::date = v_yday and jsonb_array_length(doers) > 0), '[]'::jsonb),
    'finished_yesterday', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'doers', doers) order by completed_at)
        from t where parent_id is null and status = 'done' and (completed_at at time zone 'Asia/Baghdad')::date = v_yday), '[]'::jsonb),
    'to_review', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'doers', doers, 'reviewer_id', reviewer_id) order by updated_at)
        from open_t where status = 'in_review'), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
               'done', (select count(*) from t where t.project_id = p.id and t.status = 'done'),
               'total', (select count(*) from t where t.project_id = p.id),
               'late', (select count(*) from open_t o where o.project_id = p.id and o.due_at < p_at),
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
--  Permissions (the same list as 0012, without the two request functions)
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
  public.update_my_settings(text, text, text), public.admin_set_password(uuid, text)
to authenticated;
