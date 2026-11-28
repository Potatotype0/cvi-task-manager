-- =====================================================================
--  CVI Tasks v0.1 — roles, labels, tags and tag-based visibility
--
--  Roles: admin · top_manager · manager (= lower manager) · member.
--  Admin and top manager see everything. Everyone else sees a task only
--  when they gave it, created it, do it, review it, or are tagged on it.
--  Site / Office are labels on people and tasks, not walls.
--  Departments stay in the schema but no longer decide anything.
--
--  New enum values can't be used in the same transaction that adds them,
--  so role checks below compare my_role()::text.
-- =====================================================================

alter type public.user_role add value if not exists 'top_manager';

-- ---------------------------------------------------------------------
--  Labels
-- ---------------------------------------------------------------------
create table public.labels (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('team','task')),
  name_ar    text not null,
  name_en    text not null,
  manager_id uuid references public.profiles(id) on delete set null,  -- team labels: their lower manager
  position   int  not null default 0,
  created_at timestamptz not null default now(),
  unique (kind, name_en)
);
insert into public.labels (kind, name_ar, name_en, position) values
  ('team', 'موقع', 'Site',   1),
  ('team', 'مكتب', 'Office', 2);

create table public.profile_labels (
  profile_id uuid references public.profiles(id) on delete cascade,
  label_id   uuid references public.labels(id) on delete cascade,
  primary key (profile_id, label_id)
);

create table public.task_labels (
  task_id  uuid references public.tasks(id) on delete cascade,
  label_id uuid references public.labels(id) on delete cascade,
  primary key (task_id, label_id)
);

-- People tagged on a task (besides giver, assignee and reviewer).
create table public.task_people (
  task_id  uuid references public.tasks(id) on delete cascade,
  user_id  uuid references public.profiles(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null default auth.uid(),
  added_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index task_people_user_idx on public.task_people (user_id);

-- ---------------------------------------------------------------------
--  One assignee per task, and who gave it
-- ---------------------------------------------------------------------
alter table public.tasks
  add column assignee_id uuid references public.profiles(id) on delete set null,
  add column given_by    uuid references public.profiles(id) on delete set null,
  add column due_at      timestamptz;   -- rules arrive in 0004
create index tasks_assignee_idx on public.tasks (assignee_id) where deleted_at is null;

update public.tasks t set assignee_id = (
  select a.user_id from public.task_assignees a where a.task_id = t.id order by a.assigned_at limit 1);
update public.tasks set given_by = created_by where given_by is null;
drop table public.task_assignees cascade;
drop function if exists public.assignee_activity();

-- ---------------------------------------------------------------------
--  Role helpers
-- ---------------------------------------------------------------------
create or replace function public.is_top() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role()::text in ('admin','top_manager'), false)
$$;

create or replace function public.is_manager_any() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role()::text in ('admin','top_manager','manager'), false)
$$;

-- Kept for the 0001 policies that call it: any manager level.
create or replace function public.is_staff_manager() returns boolean
language sql stable as $$ select public.is_manager_any() $$;

-- ---------------------------------------------------------------------
--  Visibility
-- ---------------------------------------------------------------------
create or replace function public.can_see_task_row(t public.tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.is_top()
    or t.created_by  = auth.uid()
    or t.given_by    = auth.uid()
    or t.assignee_id = auth.uid()
    or t.reviewer_id = auth.uid()
    or exists (select 1 from public.task_people p where p.task_id = t.id and p.user_id = auth.uid()))
$$;

-- Edit details = top level, or the person who gave the task.
create or replace function public.can_manage_task_row(t public.tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (public.is_top() or t.given_by = auth.uid())
$$;

create or replace function public.can_see_project(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.is_top()
    or exists (select 1 from public.projects p where p.id = p_project
               and (p.lead_id = auth.uid() or p.created_by = auth.uid()))
    or exists (select 1 from public.tasks t where t.project_id = p_project and t.deleted_at is null
               and public.can_see_task_row(t)))
$$;

-- Run the project (phases, columns, close, pause): top level, the lead, or any manager who can see it.
create or replace function public.manages_project(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_top()
      or exists (select 1 from public.projects p where p.id = p_project and p.lead_id = auth.uid())
      or (public.my_role()::text = 'manager' and public.can_see_project(p_project))
$$;

drop policy proj_read on public.projects;
create policy proj_read on public.projects for select to authenticated
  -- Row columns inline, so INSERT ... RETURNING passes (the new row isn't visible to subqueries yet).
  using (public.is_top() or lead_id = auth.uid() or created_by = auth.uid() or public.can_see_project(id));
drop policy proj_update on public.projects;
create policy proj_update on public.projects for update to authenticated
  using (public.manages_project(id) or created_by = auth.uid());

-- ---------------------------------------------------------------------
--  Who may give a task to whom
-- ---------------------------------------------------------------------
create or replace function public.check_assignee(p_assignee uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_target text;
begin
  if p_assignee is null or auth.uid() is null then return; end if;
  if public.is_top() then return; end if;
  if public.my_role()::text = 'manager' then
    select role::text into v_target from public.profiles where id = p_assignee and active;
    if v_target is null or v_target in ('admin','top_manager') then
      raise exception 'cannot assign to this person';
    end if;
    return;
  end if;
  if p_assignee <> auth.uid() then
    raise exception 'members can only create tasks for themselves';
  end if;
end $$;

create or replace function public.task_people_rules()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- The creator gives the task; only the server (no signed-in user) may name someone else.
    if auth.uid() is not null or new.given_by is null then
      new.given_by := coalesce(new.created_by, auth.uid());
    end if;
    perform public.check_assignee(new.assignee_id);
  elsif new.assignee_id is distinct from old.assignee_id then
    perform public.check_assignee(new.assignee_id);
    -- Whoever reassigns becomes the giver (approves, answers extension requests).
    if auth.uid() is not null then new.given_by := auth.uid(); end if;
  end if;
  return new;
end $$;

-- Runs before 0001's tasks_before_write (alphabetical: tasks_a… < tasks_b…).
create trigger tasks_a_people before insert or update on public.tasks
  for each row execute function public.task_people_rules();

-- Detail lock: people who only work a task may move it and nothing else.
-- Same as 0001 plus the assignee and giver columns.
create or replace function public.task_detail_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.can_manage_task_row(old) then
    if (new.assignee_id, new.given_by, new.due_at) is distinct from (old.assignee_id, old.given_by, old.due_at) then
      raise exception 'Only the task owner or a manager can edit task details';
    end if;
  end if;
  return new;
end $$;
create trigger tasks_a_lock before update on public.tasks
  for each row execute function public.task_detail_lock();

-- History for assignee changes.
create or replace function public.task_assignee_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' and new.assignee_id is not null)
     or (tg_op = 'UPDATE' and new.assignee_id is distinct from old.assignee_id) then
    insert into public.activity_log (task_id, project_id, actor_id, action, old_value, new_value)
    values (new.id, new.project_id, auth.uid(), 'assigned',
            case when tg_op = 'UPDATE' then old.assignee_id::text end, new.assignee_id::text);
  end if;
  return new;
end $$;
create trigger tasks_assignee_activity after insert or update on public.tasks
  for each row execute function public.task_assignee_activity();

-- Members may insert only their own tasks (check_assignee raises a clear message for the rest).
drop policy task_insert on public.tasks;
create policy task_insert on public.tasks for insert to authenticated
  with check (
    created_by = auth.uid() and public.my_role() is not null
    and (project_id is null or public.can_see_project(project_id))
    and (public.is_manager_any() or assignee_id is null or assignee_id = auth.uid())
    and (public.is_manager_any() or parent_id is null or public.can_see_task(parent_id)));

-- ---------------------------------------------------------------------
--  RPCs: assign, tag, untag
-- ---------------------------------------------------------------------
create or replace function public.assign_task(p_task uuid, p_user uuid)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update public.tasks set assignee_id = p_user where id = p_task and deleted_at is null;
  if not found then raise exception 'Task not found'; end if;
end $$;

create or replace function public.tag_person(p_task uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  if not public.is_manager_any() then raise exception 'only managers can tag'; end if;
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found or not public.can_see_task_row(t) then raise exception 'Task not found'; end if;
  insert into public.task_people (task_id, user_id, added_by) values (p_task, p_user, auth.uid())
  on conflict do nothing;
  if found then
    insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
    values (p_task, t.project_id, auth.uid(), 'tagged', p_user::text);
  end if;
end $$;

create or replace function public.untag_person(p_task uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  if not public.is_manager_any() then raise exception 'only managers can tag'; end if;
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found or not public.can_see_task_row(t) then raise exception 'Task not found'; end if;
  delete from public.task_people where task_id = p_task and user_id = p_user;
  if found then
    insert into public.activity_log (task_id, project_id, actor_id, action, old_value)
    values (p_task, t.project_id, auth.uid(), 'untagged', p_user::text);
  end if;
end $$;

-- ---------------------------------------------------------------------
--  Row Level Security for the new tables
-- ---------------------------------------------------------------------
alter table public.labels         enable row level security;
alter table public.profile_labels enable row level security;
alter table public.task_labels    enable row level security;
alter table public.task_people    enable row level security;

create policy lab_read  on public.labels for select to authenticated using (public.my_role() is not null);
create policy lab_admin on public.labels for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy pl_read  on public.profile_labels for select to authenticated using (public.my_role() is not null);
create policy pl_admin on public.profile_labels for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy tl_read  on public.task_labels for select to authenticated using (public.can_see_task(task_id));
create policy tl_write on public.task_labels for all to authenticated
  using (public.can_manage_task(task_id)) with check (public.can_manage_task(task_id));

-- Tags change only through tag_person / untag_person.
create policy tp_read on public.task_people for select to authenticated using (public.can_see_task(task_id));

grant select, insert, update, delete on public.labels, public.profile_labels, public.task_labels, public.task_people to authenticated;
grant execute on all functions in schema public to authenticated;
