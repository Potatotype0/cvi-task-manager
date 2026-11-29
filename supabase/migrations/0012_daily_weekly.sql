-- =====================================================================
--  0012 — More file types, "no work" only on request, daily + weekly
--  reports  (2026-11-29)
--
--  * File types to hand in: + AutoCAD, images, videos.
--  * Free people: only those who pressed "I have no work". Nobody is listed
--    automatically any more (the owner's call: an automatic list causes
--    trouble for staff).
--  * Daily summary at 08:00: the top level opens the big-numbers page /daily.
--  * Weekly office report: Thursday from 14:00 to every manager level,
--    whole office, no per-person numbers.
-- =====================================================================

alter table public.tasks drop constraint if exists tasks_required_file_types_check;
alter table public.tasks add constraint tasks_required_file_types_check
  check (required_file_types <@ array['revit','autocad','pdf','pptx','excel','image','video']);

-- Big files (Revit, AutoCAD, video) live on pCloud: a link can stand in for the uploaded file.
alter table public.task_deliverables drop constraint if exists task_deliverables_check;
alter table public.task_deliverables add constraint task_deliverables_check
  check ((kind = 'link'   and coalesce(trim(link), '')   <> '')
      or (kind = 'answer' and coalesce(trim(answer), '') <> '')
      or (kind = 'file'   and (attachment_id is not null or coalesce(trim(link), '') <> '')));

-- ---------------------------------------------------------------------
--  Free = asked. (has_open_work stays for anything that wants it.)
-- ---------------------------------------------------------------------
create or replace function public.free_people(p_at timestamptz default now())
returns table (profile_id uuid, reason text)
language sql stable security definer set search_path = public as $$
  select p.id, 'asked'::text
    from public.profiles p
   where public.is_manager_any()
     and p.active and p.role::text in ('manager','member')
     and p.free_since is not null
   order by p.free_since
$$;

-- ---------------------------------------------------------------------
--  Weekly office report (Saturday–Thursday week, Baghdad time)
-- ---------------------------------------------------------------------
create or replace function public.weekly_report(p_at timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day   date := (p_at at time zone 'Asia/Baghdad')::date;
  v_start date := v_day - ((extract(dow from v_day)::int - 6 + 7) % 7);   -- Saturday
  v_from  timestamptz := (v_start::timestamp) at time zone 'Asia/Baghdad';
  v_to    timestamptz := ((v_start + 7)::timestamp) at time zone 'Asia/Baghdad';
  v_prev  timestamptz := ((v_start - 7)::timestamp) at time zone 'Asia/Baghdad';
  v_out   jsonb;
begin
  if not public.is_manager_any() then raise exception 'managers only'; end if;
  with t as (
    select * from public.tasks where deleted_at is null and parent_id is null
  )
  select jsonb_build_object(
    'week_start', v_start,
    'week_end',   v_start + 5,
    'finished',         (select count(*) from t where completed_at >= v_from and completed_at < v_to),
    'finished_on_time', (select count(*) from t where completed_at >= v_from and completed_at < v_to
                                                 and (due_at is null or completed_at <= due_at)),
    'finished_late',    (select count(*) from t where completed_at >= v_from and completed_at < v_to and completed_at > due_at),
    'new',              (select count(*) from t where created_at >= v_from and created_at < v_to),
    'open_now',         (select count(*) from t where status <> 'done' and not public.in_closed_round(round_id)),
    'late_now',         (select count(*) from t where status <> 'done' and due_at < p_at and not public.in_closed_round(round_id)),
    'extensions',       (select count(*) from public.extension_requests e where e.created_at >= v_from and e.created_at < v_to),
    'last_week', jsonb_build_object(
      'finished', (select count(*) from t where completed_at >= v_prev and completed_at < v_from),
      'new',      (select count(*) from t where created_at >= v_prev and created_at < v_from)),
    'projects_closed', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'round', r.number) order by r.closed_at)
        from public.project_rounds r join public.projects p on p.id = r.project_id
       where r.closed_at >= v_from and r.closed_at < v_to and p.deleted_at is null), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(x order by x->>'name') from (
        select jsonb_build_object('id', p.id, 'name', p.name,
                 'done',  (select count(*) from t where t.project_id = p.id and t.status = 'done' and not public.in_closed_round(t.round_id)),
                 'total', (select count(*) from t where t.project_id = p.id and not public.in_closed_round(t.round_id)),
                 'done_this_week', (select count(*) from t where t.project_id = p.id and completed_at >= v_from and completed_at < v_to),
                 'late',  (select count(*) from t where t.project_id = p.id and status <> 'done' and due_at < p_at
                             and not public.in_closed_round(t.round_id)),
                 'paused', p.paused_at is not null and p.resumed_at is null) as x
          from public.projects p
         where p.status = 'active' and p.deleted_at is null and p.archived_at is null) s), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

-- ---------------------------------------------------------------------
--  Reminders: free count = asked only; daily link; Thursday weekly report
-- ---------------------------------------------------------------------
create or replace function public.queue_reminders(p_at timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d date := (p_at at time zone 'Asia/Baghdad')::date;
  v_morning boolean := (p_at at time zone 'Asia/Baghdad')::time >= time '08:00';
  v_afternoon boolean := (p_at at time zone 'Asia/Baghdad')::time >= time '14:00';
  v_n int := 0;
  r record;
  v_label uuid;
  v_late int; v_today int; v_free int;
  v_week jsonb;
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
    -- Morning summary: whole office for admin and top manager (big-numbers page), their team for a lower manager.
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
       where p.active and p.role::text in ('manager','member') and p.free_since is not null
         and (r.role <> 'manager' or exists (select 1 from public.profile_labels pl where pl.profile_id = p.id and pl.label_id = v_label));
      perform public.notify(r.id, 'morning', null, v_late || '|' || v_today || '|' || v_free, null,
                            case when r.role = 'manager' then '/summary' else '/daily' end);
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

  -- Weekly office report: Thursday afternoon, every manager level.
  if extract(dow from v_d) = 4 and v_afternoon then
    for r in select id from public.profiles where active and role::text in ('admin','top_manager','manager') loop
      insert into public.reminders_sent (user_id, kind, ref) values (r.id, 'weekly', v_d::text) on conflict do nothing;
      if not found then continue; end if;
      if v_week is null then
        -- Counted here: weekly_report checks the caller's role and the cron job runs with no user.
        select jsonb_build_object(
          'finished', count(*) filter (where completed_at >= ((v_d - 5)::timestamp at time zone 'Asia/Baghdad')),
          'new',      count(*) filter (where created_at   >= ((v_d - 5)::timestamp at time zone 'Asia/Baghdad')),
          'late',     count(*) filter (where status <> 'done' and due_at < p_at and not public.in_closed_round(round_id)))
          into v_week from public.tasks where deleted_at is null and parent_id is null;
      end if;
      perform public.notify(r.id, 'weekly', null,
                            (v_week->>'finished') || '|' || (v_week->>'late') || '|' || (v_week->>'new'), null, '/weekly');
      v_n := v_n + 1;
    end loop;
  end if;
  return v_n;
end $$;

-- ---------------------------------------------------------------------
--  Permissions (same list as 0011, plus weekly_report)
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
  public.accept_request(uuid), public.decline_request(uuid, text),
  public.close_project(uuid, text), public.undo_close_project(uuid), public.reopen_project(uuid),
  public.pause_project(uuid, text), public.resume_project(uuid), public.stalled_projects(),
  public.office_summary(uuid, timestamptz), public.weekly_report(timestamptz),
  public.save_push_subscription(text, text, text, text), public.delete_push_subscription(text),
  public.update_my_settings(text, text, text), public.admin_set_password(uuid, text)
to authenticated;
