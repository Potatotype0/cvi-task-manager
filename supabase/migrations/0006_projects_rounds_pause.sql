-- =====================================================================
--  CVI Tasks v0.1 — project rounds (R1, R2…), close, reopen, pause,
--  stall detection and the 30-day trash.
-- =====================================================================

alter table public.projects
  add column paused_at  timestamptz,
  add column pause_note text,
  add column resumed_at timestamptz,
  add column deleted_at timestamptz;

-- Push to one person; Task 9 (0008) replaces this stub with the real queue.
create or replace function public.notify_event(p_user uuid, p_title text, p_body text, p_url text)
returns void language sql security definer set search_path = public as $$ select null::void $$;

-- A project lead is a manager, top manager or admin.
create or replace function public.project_lead_rule()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.lead_id is not null and (tg_op = 'INSERT' or new.lead_id is distinct from old.lead_id)
     and not exists (select 1 from public.profiles where id = new.lead_id
                     and role::text in ('admin','top_manager','manager')) then
    raise exception 'LEAD_MUST_BE_MANAGER';
  end if;
  return new;
end $$;
create trigger projects_lead_rule before insert or update on public.projects
  for each row execute function public.project_lead_rule();

-- ---------------------------------------------------------------------
--  Rounds
-- ---------------------------------------------------------------------
create table public.project_rounds (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  number     int  not null,
  started_at timestamptz not null default now(),
  closed_at  timestamptz,
  closed_by  uuid references public.profiles(id) on delete set null,
  close_note text,
  unique (project_id, number)
);

insert into public.project_rounds (project_id, number, started_at)
select id, 1, created_at from public.projects;

create or replace function public.project_first_round()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.project_rounds (project_id, number) values (new.id, 1);
  return new;
end $$;
create trigger projects_first_round after insert on public.projects
  for each row execute function public.project_first_round();

alter table public.tasks add column round_id uuid references public.project_rounds(id) on delete set null;
update public.tasks t set round_id = r.id from public.project_rounds r where r.project_id = t.project_id;

-- New tasks join the project's latest round; tasks in a closed round are history.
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
  elsif tg_op = 'INSERT' or new.project_id is distinct from old.project_id then
    select id, closed_at into new.round_id, v_closed from public.project_rounds
     where project_id = new.project_id order by number desc limit 1;
    if v_closed is not null and auth.uid() is not null then raise exception 'ROUND_CLOSED'; end if;
  end if;
  return new;
end $$;
create trigger tasks_0_round before insert or update on public.tasks
  for each row execute function public.task_round_rules();

-- ---------------------------------------------------------------------
--  Close / undo / reopen / pause / resume
-- ---------------------------------------------------------------------
create or replace function public.project_log(p_project uuid, p_action text, p_value text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.activity_log (project_id, actor_id, action, new_value) values (p_project, auth.uid(), p_action, p_value)
$$;

create or replace function public.require_project_manager(p_project uuid)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects;
begin
  select * into p from public.projects where id = p_project and deleted_at is null;
  if not found then raise exception 'Project not found'; end if;
  if not (public.is_manager_any() and public.manages_project(p_project)) then
    raise exception 'only managers can close, pause or reopen a project';
  end if;
  return p;
end $$;

create or replace function public.close_project(p_project uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare p public.projects; v_top uuid;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'COMMENT_REQUIRED'; end if;
  p := public.require_project_manager(p_project);
  update public.project_rounds set closed_at = now(), closed_by = auth.uid(), close_note = p_note
   where project_id = p_project and closed_at is null;
  update public.projects set status = 'completed', end_date = coalesce(end_date, current_date) where id = p_project;
  perform public.project_log(p_project, 'project_closed', p_note);
  for v_top in select id from public.profiles where role::text = 'top_manager' and active and id <> auth.uid() loop
    perform public.notify_event(v_top, 'project_closed', p.name, '/projects/' || p_project);
  end loop;
end $$;

-- The closer may undo for 10 minutes (the screen offers 10 seconds); the admin any time.
create or replace function public.undo_close_project(p_project uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.project_rounds;
begin
  select * into r from public.project_rounds where project_id = p_project order by number desc limit 1;
  if r.closed_at is null then raise exception 'Project is not closed'; end if;
  if not (public.is_admin() or (r.closed_by = auth.uid() and r.closed_at > now() - interval '10 minutes')) then
    raise exception 'only the person who closed it (within 10 minutes) or the admin can undo';
  end if;
  update public.project_rounds set closed_at = null, closed_by = null, close_note = null where id = r.id;
  update public.projects set status = 'active' where id = p_project;
  perform public.project_log(p_project, 'project_close_undone');
end $$;

create or replace function public.reopen_project(p_project uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_next int;
begin
  perform public.require_project_manager(p_project);
  if exists (select 1 from public.project_rounds where project_id = p_project and closed_at is null) then
    raise exception 'Project is not closed';
  end if;
  select coalesce(max(number), 0) + 1 into v_next from public.project_rounds where project_id = p_project;
  insert into public.project_rounds (project_id, number) values (p_project, v_next);
  update public.projects set status = 'active', end_date = null where id = p_project;
  perform public.project_log(p_project, 'project_reopened', 'R' || v_next);
  return v_next;
end $$;

create or replace function public.pause_project(p_project uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'COMMENT_REQUIRED'; end if;
  perform public.require_project_manager(p_project);
  update public.projects set status = 'on_hold', paused_at = now(), pause_note = p_note, resumed_at = null
   where id = p_project;
  perform public.project_log(p_project, 'project_paused', p_note);
end $$;

create or replace function public.resume_project(p_project uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.require_project_manager(p_project);
  update public.projects set status = 'active', resumed_at = now() where id = p_project and status = 'on_hold';
  if not found then raise exception 'Project is not paused'; end if;
  perform public.project_log(p_project, 'project_resumed');
end $$;

-- Active projects with no activity for 14 days, among those the caller can see.
create or replace function public.stalled_projects()
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.projects p
   where p.status = 'active' and p.deleted_at is null and public.can_see_project(p.id)
     and coalesce((select max(a.created_at) from public.activity_log a where a.project_id = p.id), p.created_at)
         < now() - interval '14 days'
$$;

-- Hard-delete what has been in the trash for more than 30 days (scheduled; admin may run it).
create or replace function public.purge_trash()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admin only'; end if;
  delete from public.tasks    where deleted_at < now() - interval '30 days';
  delete from public.projects where deleted_at < now() - interval '30 days';
end $$;

alter table public.project_rounds enable row level security;
create policy rnd_read on public.project_rounds for select to authenticated using (public.can_see_project(project_id));

grant select on public.project_rounds to authenticated;
grant execute on all functions in schema public to authenticated;
