-- =====================================================================
--  CVI Tasks — FULL SETUP in one paste (generated; do not edit by hand).
--  FOR A BRAND-NEW, EMPTY SUPABASE PROJECT ONLY. Builds everything from
--  migrations 0001_core.sql … 0055_draft_form.sql.
--  It deletes nothing. On a database that already has the app it stops at
--  the first line and changes nothing. For a database in use, run only the
--  new migrations/00xx_*.sql files, one by one.
-- =====================================================================

-- ===== setup-head.sql =====

-- =====================================================================
--  First part of setup-all.sql: for a BRAND-NEW, EMPTY Supabase project only.
--
--  Nothing in this project deletes the app's data any more (owner's rule,
--  2026-12-14, after staging was wiped by the old reset file). This file
--  deletes nothing: if the app is already in the database, even with no
--  projects or tasks, it stops with an error and NOTHING changes.
--  There is no switch to turn this off.
--
--  To add new features to a database in use, run ONLY the new
--  migrations/00xx_*.sql files, one by one, in number order.
-- =====================================================================
do $$
begin
  if to_regclass('public.profiles') is not null or to_regclass('public.tasks') is not null then
    raise exception 'STOPPED: this database already has CVI Tasks in it. This file is only for a brand-new project, and nothing was changed. To add new features, run only the new migrations/00xx files one by one.';
  end if;
end $$;

grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables    to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;


-- ===== migrations/0001_core.sql =====
-- =====================================================================
--  CVI Task Manager v3 — 0001 core (Phase 1)
--  People, departments, projects, phases, board columns, tasks,
--  checklists, comments, attachments, reviews, activity log, security.
--  Runs on an EMPTY public schema (see supabase/reset-live.sql).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
--  Types
-- ---------------------------------------------------------------------
create type public.user_role       as enum ('admin','manager','member','guest');
create type public.project_type    as enum ('residential','commercial','industrial','infrastructure','interior');
create type public.project_status  as enum ('planning','active','on_hold','completed','cancelled');
create type public.task_status     as enum ('todo','in_progress','in_review','done');
create type public.task_priority   as enum ('urgent','high','medium','low');
create type public.review_decision as enum ('approved','changes_requested');

-- ---------------------------------------------------------------------
--  Departments & people
-- ---------------------------------------------------------------------
create table public.departments (
  id         uuid primary key default gen_random_uuid(),
  name_ar    text not null,
  name_en    text not null,
  position   int  not null default 0,
  created_at timestamptz not null default now()
);

insert into public.departments (name_ar, name_en, position) values
  ('العمارة',          'Architecture',  1),
  ('التصميم الداخلي',  'Interior',      2),
  ('الإشراف الموقعي',  'Site',          3),
  ('الأنظمة MEP',      'MEP',           4),
  ('الرسم التنفيذي',   'Drafting',      5),
  ('الإظهار المعماري', 'Visualization', 6),
  ('الإدارة',          'Administration',7),
  ('الحسابات',         'Accounts',      8);

-- Only usernames listed here can create an account (sign-up is gated by trigger).
create table public.invites (
  username      text primary key check (username ~ '^[a-z0-9._-]{2,32}$'),
  full_name     text not null,
  role          public.user_role not null default 'member',
  department_id uuid references public.departments(id) on delete set null,
  phone         text,
  created_at    timestamptz not null default now()
);

create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text unique not null,
  full_name     text not null,
  role          public.user_role not null default 'member',
  department_id uuid references public.departments(id) on delete set null,
  phone         text,
  avatar_path   text,
  locale        text not null default 'ar' check (locale in ('ar','en')),
  theme         text not null default 'dark' check (theme in ('dark','light','system')),
  capacity_hours_week numeric(5,1) not null default 40,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- Company-issued passwords. Admin only; staff are told the admin can see them.
create table public.account_passwords (
  username   text primary key,
  password   text not null,
  updated_at timestamptz not null default now()
);

-- Users sign in as <username>@cvi-tasks.local.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_username text := lower(split_part(new.email, '@', 1));
  v_inv public.invites;
begin
  select * into v_inv from public.invites where username = v_username;
  if not found then
    raise exception 'Username % is not invited', v_username;
  end if;
  insert into public.profiles (id, username, full_name, role, department_id, phone)
  values (new.id, v_username, v_inv.full_name, v_inv.role, v_inv.department_id, v_inv.phone);
  delete from public.invites where username = v_username;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep an existing admin login across a rebuild; otherwise invite one.
insert into public.profiles (id, username, full_name, role)
select id, 'admin', 'مدير النظام', 'admin' from auth.users where email = 'admin@cvi-tasks.local'
on conflict do nothing;
insert into public.invites (username, full_name, role)
select 'admin', 'مدير النظام', 'admin'
where not exists (select 1 from public.profiles where username = 'admin');

-- ---------------------------------------------------------------------
--  Who am I — helpers for the security rules
-- ---------------------------------------------------------------------
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.my_dept() returns uuid
language sql stable security definer set search_path = public as $$
  select department_id from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_admin() returns boolean
language sql stable as $$ select coalesce(public.my_role() = 'admin', false) $$;

create or replace function public.is_staff_manager() returns boolean
language sql stable as $$ select coalesce(public.my_role() in ('admin','manager'), false) $$;

-- ---------------------------------------------------------------------
--  Projects, phases, board columns, members
-- ---------------------------------------------------------------------
create table public.projects (
  id            uuid primary key default gen_random_uuid(),
  code          text unique,
  name          text not null,
  client_name   text,
  location      text,
  type          public.project_type not null default 'residential',
  status        public.project_status not null default 'active',
  start_date    date,
  end_date      date,
  budget_hours  numeric(8,1),
  cover_path    text,
  lead_id       uuid references public.profiles(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  track_hours   boolean not null default false,
  archived_at   timestamptz,
  created_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.project_members (
  project_id uuid references public.projects(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  added_at   timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table public.project_phases (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name_ar    text not null,
  name_en    text not null,
  position   int  not null default 0,
  start_date date,
  end_date   date,
  created_at timestamptz not null default now()
);

-- Every project has 4 core columns (one per status). Extra columns belong to a status.
create table public.board_columns (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  status     public.task_status not null,
  name_ar    text not null,
  name_en    text not null,
  position   int  not null default 0,
  is_core    boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index board_columns_one_core on public.board_columns (project_id, status) where is_core;

create or replace function public.project_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.project_phases (project_id, name_ar, name_en, position) values
    (new.id, 'الفكرة التصميمية',        'Concept',                 1),
    (new.id, 'التصميم الأولي',          'Schematic Design',        2),
    (new.id, 'تطوير التصميم',           'Design Development',      3),
    (new.id, 'المخططات التنفيذية',      'Construction Documents',  4),
    (new.id, 'المناقصة',                'Tender',                  5),
    (new.id, 'الإشراف الموقعي',         'Site Supervision',        6),
    (new.id, 'التسليم',                 'Handover',                7);
  insert into public.board_columns (project_id, status, name_ar, name_en, position, is_core) values
    (new.id, 'todo',        'للتنفيذ',      'To do',       10, true),
    (new.id, 'in_progress', 'قيد العمل',    'In progress', 20, true),
    (new.id, 'in_review',   'للمراجعة',     'In review',   30, true),
    (new.id, 'done',        'منجز',         'Done',        40, true);
  if new.lead_id is not null then
    insert into public.project_members (project_id, user_id) values (new.id, new.lead_id)
    on conflict do nothing;
  end if;
  return new;
end $$;

create trigger projects_defaults after insert on public.projects
  for each row execute function public.project_defaults();

-- ---------------------------------------------------------------------
--  Tasks
-- ---------------------------------------------------------------------
create sequence public.task_number_seq;

create table public.tasks (
  id                uuid primary key default gen_random_uuid(),
  number            bigint not null unique default nextval('public.task_number_seq'),
  title             text not null check (length(trim(title)) > 0),
  description       jsonb,                                -- rich text (tiptap JSON)
  status            public.task_status not null default 'todo',
  column_id         uuid references public.board_columns(id) on delete set null,
  priority          public.task_priority not null default 'medium',
  project_id        uuid references public.projects(id) on delete cascade,
  phase_id          uuid references public.project_phases(id) on delete set null,
  department_id     uuid references public.departments(id) on delete set null,
  parent_id         uuid references public.tasks(id) on delete cascade,
  reviewer_id       uuid references public.profiles(id) on delete set null,
  approval_required boolean not null default true,
  start_date        date,
  due_date          date,
  estimate_hours    numeric(6,1),
  tags              text[] not null default '{}',
  sort_order        double precision not null default extract(epoch from now()),
  created_by        uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  completed_at      timestamptz,
  deleted_at        timestamptz
);
create index tasks_project_idx  on public.tasks (project_id) where deleted_at is null;
create index tasks_parent_idx   on public.tasks (parent_id);
create index tasks_due_idx      on public.tasks (due_date) where deleted_at is null and status <> 'done';
create index tasks_tags_idx     on public.tasks using gin (tags);

create table public.task_assignees (
  task_id     uuid references public.tasks(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index task_assignees_user_idx on public.task_assignees (user_id);

create table public.task_dependencies (
  task_id       uuid references public.tasks(id) on delete cascade,
  blocked_by_id uuid references public.tasks(id) on delete cascade,
  primary key (task_id, blocked_by_id),
  check (task_id <> blocked_by_id)
);

create table public.checklist_items (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  position    int  not null default 0,
  text        text not null,
  required    boolean not null default true,
  needs_proof boolean not null default false,
  done        boolean not null default false,
  done_by     uuid references public.profiles(id) on delete set null,
  done_at     timestamptz,
  proof_path  text
);
create index checklist_task_idx on public.checklist_items (task_id);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  parent_id  uuid references public.comments(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  body       text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now(),
  edited_at  timestamptz,
  deleted_at timestamptz
);
create index comments_task_idx on public.comments (task_id);

create table public.comment_mentions (
  comment_id uuid references public.comments(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  task_id    uuid not null references public.tasks(id) on delete cascade,
  primary key (comment_id, user_id)
);
create index comment_mentions_user_idx on public.comment_mentions (user_id, task_id);

create table public.comment_reactions (
  comment_id uuid references public.comments(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade default auth.uid(),
  emoji      text not null check (length(emoji) <= 16),
  primary key (comment_id, user_id, emoji)
);

create table public.attachments (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  comment_id  uuid references public.comments(id) on delete cascade,
  path        text not null,            -- storage: task-files/<task_id>/<file>
  name        text not null,
  mime        text,
  size_bytes  bigint,
  uploaded_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index attachments_task_idx on public.attachments (task_id);

create table public.reviews (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  reviewer_id uuid references public.profiles(id) on delete set null,
  decision    public.review_decision not null,
  comment     text,
  created_at  timestamptz not null default now()
);
create index reviews_task_idx on public.reviews (task_id);

create table public.activity_log (
  id         bigint generated always as identity primary key,
  task_id    uuid references public.tasks(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  actor_id   uuid references public.profiles(id) on delete set null,
  action     text not null,          -- created | changed | assigned | unassigned | reviewed | commented
  field      text,
  old_value  text,
  new_value  text,
  created_at timestamptz not null default now()
);
create index activity_task_idx on public.activity_log (task_id, created_at);

-- ---------------------------------------------------------------------
--  Visibility
--  Member: tasks assigned to them, reviewing, created, or @mentioned in.
--  Manager: + everything in their department + projects they lead.
--  Admin: everything.
-- ---------------------------------------------------------------------
create or replace function public.manages_project(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.projects p
    where p.id = p_project
      and ( p.lead_id = auth.uid()
         or (public.my_role() = 'manager' and p.department_id = public.my_dept()) ))
$$;

-- Task links that make a task "mine", by task id (for child tables).
create or replace function public.task_is_mine(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.task_assignees where task_id = p_task and user_id = auth.uid())
      or exists (select 1 from public.comment_mentions where task_id = p_task and user_id = auth.uid())
      or exists (select 1 from public.tasks t where t.id = p_task
                 and (t.created_by = auth.uid() or t.reviewer_id = auth.uid()))
$$;

-- Row-level test on the task's own columns, so INSERT ... RETURNING passes.
create or replace function public.can_see_task_row(t public.tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.is_admin()
    or t.created_by = auth.uid()
    or t.reviewer_id = auth.uid()
    or (public.my_role() = 'manager' and t.department_id = public.my_dept())
    or (t.project_id is not null and public.manages_project(t.project_id))
    or exists (select 1 from public.task_assignees a where a.task_id = t.id and a.user_id = auth.uid())
    or exists (select 1 from public.comment_mentions m where m.task_id = t.id and m.user_id = auth.uid()))
$$;

create or replace function public.can_see_task(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.can_see_task_row(t) from public.tasks t where t.id = p_task), false)
$$;

create or replace function public.can_manage_task_row(t public.tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.is_admin()
    or t.created_by = auth.uid()
    or (public.my_role() = 'manager' and t.department_id = public.my_dept())
    or (t.project_id is not null and public.manages_project(t.project_id)))
$$;

create or replace function public.can_manage_task(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.can_manage_task_row(t) from public.tasks t where t.id = p_task), false)
$$;

create or replace function public.can_see_project(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.manages_project(p_project)
    or exists (select 1 from public.projects p where p.id = p_project and p.created_by = auth.uid())
    or exists (select 1 from public.project_members m where m.project_id = p_project and m.user_id = auth.uid())
    or exists (select 1 from public.tasks t where t.project_id = p_project and t.deleted_at is null
               and public.can_see_task_row(t)))
$$;

-- ---------------------------------------------------------------------
--  Task rules (triggers)
-- ---------------------------------------------------------------------
create or replace function public.task_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_col public.board_columns;
  v_manager boolean;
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

    -- People who only work the task may move it and nothing else.
    if not v_manager then
      if (new.title, new.description, new.priority, new.project_id, new.phase_id, new.department_id,
          new.parent_id, new.reviewer_id, new.approval_required, new.start_date, new.due_date,
          new.estimate_hours, new.tags, new.created_by, new.deleted_at)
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

create trigger tasks_before_write before insert or update on public.tasks
  for each row execute function public.task_before_write();

-- Activity log: one row per changed field.
create or replace function public.task_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  f text;
  o jsonb;
  n jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.activity_log (task_id, project_id, actor_id, action)
    values (new.id, new.project_id, auth.uid(), 'created');
    return new;
  end if;
  o := to_jsonb(old);
  n := to_jsonb(new);
  foreach f in array array['title','status','column_id','priority','project_id','phase_id','department_id',
                           'reviewer_id','approval_required','start_date','due_date','estimate_hours',
                           'tags','parent_id','deleted_at','description'] loop
    if o->f is distinct from n->f then
      insert into public.activity_log (task_id, project_id, actor_id, action, field, old_value, new_value)
      values (new.id, new.project_id, auth.uid(), 'changed', f,
              case when f = 'description' then null else o->>f end,
              case when f = 'description' then null else n->>f end);
    end if;
  end loop;
  return new;
end $$;

create trigger tasks_activity after insert or update on public.tasks
  for each row execute function public.task_activity();

create or replace function public.assignee_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity_log (task_id, actor_id, action, new_value)
    values (new.task_id, auth.uid(), 'assigned', new.user_id::text);
    return new;
  end if;
  insert into public.activity_log (task_id, actor_id, action, old_value)
  values (old.task_id, auth.uid(), 'unassigned', old.user_id::text);
  return old;
end $$;

create trigger task_assignees_activity after insert or delete on public.task_assignees
  for each row execute function public.assignee_activity();

-- Workers tick items and attach proof; only managers/owners change the list itself.
create or replace function public.checklist_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.can_manage_task(old.task_id) then
    if (new.text, new.required, new.needs_proof, new.position, new.task_id)
       is distinct from (old.text, old.required, old.needs_proof, old.position, old.task_id) then
      raise exception 'Only the task owner or a manager can change checklist items';
    end if;
  end if;
  if new.done and not old.done then
    new.done_by := auth.uid();
    new.done_at := now();
  elsif not new.done then
    new.done_by := null;
    new.done_at := null;
  end if;
  return new;
end $$;

create trigger checklist_before_update before update on public.checklist_items
  for each row execute function public.checklist_before_update();

-- Review decision: approve, or request changes (back to In progress with a comment).
create or replace function public.review_task(p_task uuid, p_decision public.review_decision, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found then raise exception 'Task not found'; end if;
  if not (t.reviewer_id = auth.uid() or public.can_manage_task_row(t)) then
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

-- ---------------------------------------------------------------------
--  Admin tools
-- ---------------------------------------------------------------------
create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if length(p_password) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')) where id = p_user;
  insert into public.account_passwords (username, password)
  select username, p_password from public.profiles where id = p_user
  on conflict (username) do update set password = excluded.password, updated_at = now();
end $$;

-- ---------------------------------------------------------------------
--  Row Level Security
-- ---------------------------------------------------------------------
alter table public.departments       enable row level security;
alter table public.invites           enable row level security;
alter table public.profiles          enable row level security;
alter table public.account_passwords enable row level security;
alter table public.projects          enable row level security;
alter table public.project_members   enable row level security;
alter table public.project_phases    enable row level security;
alter table public.board_columns     enable row level security;
alter table public.tasks             enable row level security;
alter table public.task_assignees    enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.checklist_items   enable row level security;
alter table public.comments          enable row level security;
alter table public.comment_mentions  enable row level security;
alter table public.comment_reactions enable row level security;
alter table public.attachments       enable row level security;
alter table public.reviews           enable row level security;
alter table public.activity_log      enable row level security;

-- Departments & people
create policy dep_read  on public.departments for select to authenticated using (public.my_role() is not null);
create policy dep_admin on public.departments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy inv_admin on public.invites for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy prof_read on public.profiles for select to authenticated using (public.my_role() is not null);
create policy prof_admin on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- Everyone may change their own language, theme and phone (role/department stay locked).
create or replace function public.update_my_settings(p_locale text, p_theme text, p_phone text default null)
returns void language sql security definer set search_path = public as $$
  update public.profiles
     set locale = coalesce(p_locale, locale), theme = coalesce(p_theme, theme), phone = coalesce(p_phone, phone)
   where id = auth.uid()
$$;

create policy pw_admin on public.account_passwords for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Projects
create policy proj_read on public.projects for select to authenticated
  using (public.is_admin() or lead_id = auth.uid() or created_by = auth.uid()
         or (public.my_role() = 'manager' and department_id = public.my_dept())
         or public.can_see_project(id));
create policy proj_insert on public.projects for insert to authenticated
  with check (public.is_staff_manager() and created_by = auth.uid());
create policy proj_update on public.projects for update to authenticated
  using (public.manages_project(id) or created_by = auth.uid());
create policy proj_delete on public.projects for delete to authenticated
  using (public.is_admin());

create policy pm_read on public.project_members for select to authenticated
  using (public.can_see_project(project_id));
create policy pm_write on public.project_members for all to authenticated
  using (public.manages_project(project_id)) with check (public.manages_project(project_id));

create policy phase_read on public.project_phases for select to authenticated
  using (public.can_see_project(project_id));
create policy phase_write on public.project_phases for all to authenticated
  using (public.manages_project(project_id)) with check (public.manages_project(project_id));

create policy col_read on public.board_columns for select to authenticated
  using (public.can_see_project(project_id));
create policy col_write on public.board_columns for all to authenticated
  using (public.manages_project(project_id) and not is_core)
  with check (public.manages_project(project_id) and not is_core);

-- Tasks
create policy task_read on public.tasks for select to authenticated
  using (public.can_see_task_row(tasks));
create policy task_insert on public.tasks for insert to authenticated
  with check (
    created_by = auth.uid() and public.my_role() in ('admin','manager','member')
    and (project_id is null or public.can_see_project(project_id))
    and (public.is_staff_manager() or parent_id is null or public.can_see_task(parent_id)));
create policy task_update on public.tasks for update to authenticated
  using (public.can_see_task_row(tasks));
create policy task_delete on public.tasks for delete to authenticated
  using (public.is_admin());

-- Members may only assign themselves; managers/owners assign anyone.
create policy asg_read on public.task_assignees for select to authenticated
  using (public.can_see_task(task_id));
create policy asg_insert on public.task_assignees for insert to authenticated
  with check (public.can_manage_task(task_id)
              and (public.is_staff_manager() or user_id = auth.uid()));
create policy asg_delete on public.task_assignees for delete to authenticated
  using (public.can_manage_task(task_id));

create policy dep_task_read on public.task_dependencies for select to authenticated
  using (public.can_see_task(task_id));
create policy dep_task_write on public.task_dependencies for all to authenticated
  using (public.can_manage_task(task_id)) with check (public.can_manage_task(task_id));

create policy chk_read on public.checklist_items for select to authenticated
  using (public.can_see_task(task_id));
create policy chk_update on public.checklist_items for update to authenticated
  using (public.can_see_task(task_id));
create policy chk_insert on public.checklist_items for insert to authenticated
  with check (public.can_manage_task(task_id));
create policy chk_delete on public.checklist_items for delete to authenticated
  using (public.can_manage_task(task_id));

create policy com_read on public.comments for select to authenticated
  using (public.can_see_task(task_id));
create policy com_insert on public.comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_see_task(task_id));
create policy com_update on public.comments for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());

-- A comment's author records who it mentions; mentioning someone shares the task with them.
create policy men_read on public.comment_mentions for select to authenticated
  using (public.can_see_task(task_id));
create policy men_insert on public.comment_mentions for insert to authenticated
  with check (exists (select 1 from public.comments c
                      where c.id = comment_mentions.comment_id and c.author_id = auth.uid()
                        and c.task_id = comment_mentions.task_id));

create policy rx_read on public.comment_reactions for select to authenticated
  using (exists (select 1 from public.comments c where c.id = comment_id and public.can_see_task(c.task_id)));
create policy rx_own on public.comment_reactions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid()
              and exists (select 1 from public.comments c where c.id = comment_id and public.can_see_task(c.task_id)));

create policy att_read on public.attachments for select to authenticated
  using (public.can_see_task(task_id));
create policy att_insert on public.attachments for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_see_task(task_id));
create policy att_delete on public.attachments for delete to authenticated
  using (uploaded_by = auth.uid() or public.can_manage_task(task_id));

create policy rev_read on public.reviews for select to authenticated
  using (public.can_see_task(task_id));

create policy act_read on public.activity_log for select to authenticated
  using ((task_id is not null and public.can_see_task(task_id))
         or (task_id is null and project_id is not null and public.can_see_project(project_id)));

-- ---------------------------------------------------------------------
--  Grants
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------
--  File storage: task-files/<task_id>/<file name>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('task-files', 'task-files', false)
on conflict (id) do nothing;

create policy task_files_read on storage.objects for select to authenticated
  using (bucket_id = 'task-files' and public.can_see_task(((storage.foldername(name))[1])::uuid));
create policy task_files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'task-files' and public.can_see_task(((storage.foldername(name))[1])::uuid));
create policy task_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'task-files' and owner = auth.uid());

-- Live updates (used from Phase 2).
alter publication supabase_realtime add table public.tasks, public.comments, public.task_assignees;


-- ===== migrations/0002_light_default.sql =====
-- The CVI look is paper (light) by default; ink (dark) is a choice.
alter table public.profiles alter column theme set default 'light';
update public.profiles set theme = 'light' where theme = 'dark';


-- ===== migrations/0003_roles_labels_tags.sql =====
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


-- ===== migrations/0004_deadlines_deliverables.sql =====
-- =====================================================================
--  CVI Tasks v0.1 — deadlines, "Got it", extensions, deliverables
--
--  due_at (timestamptz) is the deadline. due_date stays as the Baghdad
--  calendar day of due_at, kept in step by trigger, so lists and filters
--  keep working. Setting only a date means 16:00 Baghdad.
-- =====================================================================

alter table public.tasks
  add column acknowledged_at       timestamptz,
  add column required_deliverables text[] not null default '{}'
    check (required_deliverables <@ array['file','link','answer']);

update public.tasks
   set due_at = (due_date + time '16:00') at time zone 'Asia/Baghdad'
 where due_at is null and due_date is not null;
update public.tasks
   set due_date = (due_at at time zone 'Asia/Baghdad')::date
 where due_at is not null;

-- Keep due_at and due_date in step. Runs first (tasks_0_… sorts before tasks_a_…).
create or replace function public.task_due_sync()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.due_at is null and new.due_date is not null then
      new.due_at := (new.due_date + time '16:00') at time zone 'Asia/Baghdad';
    end if;
  elsif new.due_at is not distinct from old.due_at and new.due_date is distinct from old.due_date then
    new.due_at := case when new.due_date is null then null
                       else (new.due_date + time '16:00') at time zone 'Asia/Baghdad' end;
  end if;
  new.due_date := (new.due_at at time zone 'Asia/Baghdad')::date;
  return new;
end $$;
create trigger tasks_0_due before insert or update on public.tasks
  for each row execute function public.task_due_sync();

-- Detail lock (replaces 0003's): a deadline only moves through the giver or an extension.
create or replace function public.task_detail_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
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

-- Assignment rules (replaces 0003's): adds the required deadline and resets "Got it".
create or replace function public.task_people_rules()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null or new.given_by is null then
      new.given_by := coalesce(new.created_by, auth.uid());
    end if;
    perform public.check_assignee(new.assignee_id);
  elsif new.assignee_id is distinct from old.assignee_id then
    perform public.check_assignee(new.assignee_id);
    if auth.uid() is not null then new.given_by := auth.uid(); end if;
    new.acknowledged_at := null;
  end if;
  if new.assignee_id is not null and new.due_at is null
     and new.assignee_id is distinct from coalesce(new.created_by, auth.uid()) then
    raise exception 'DEADLINE_REQUIRED';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
--  Deliverables
-- ---------------------------------------------------------------------
create table public.task_deliverables (
  id            uuid primary key default gen_random_uuid(),
  task_id       uuid not null references public.tasks(id) on delete cascade,
  kind          text not null check (kind in ('file','link','answer')),
  link          text,
  answer        text,
  attachment_id uuid references public.attachments(id) on delete cascade,
  created_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  check ((kind = 'link'   and coalesce(trim(link), '')   <> '')
      or (kind = 'answer' and coalesce(trim(answer), '') <> '')
      or (kind = 'file'   and attachment_id is not null))
);
create index task_deliverables_task_idx on public.task_deliverables (task_id);

-- Who may move a task, and what finishing needs.
create or replace function public.task_status_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if auth.uid() is not null and not (public.can_manage_task_row(old)
       or old.assignee_id = auth.uid() or old.reviewer_id = auth.uid()) then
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
create trigger tasks_a_status before update on public.tasks
  for each row execute function public.task_status_rules();

-- ---------------------------------------------------------------------
--  Extensions
-- ---------------------------------------------------------------------
create table public.extension_requests (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references public.tasks(id) on delete cascade,
  requested_by uuid references public.profiles(id) on delete set null default auth.uid(),
  new_due_at   timestamptz not null,
  reason       text not null,
  status       text not null default 'pending' check (status in ('pending','approved','declined')),
  decided_by   uuid references public.profiles(id) on delete set null,
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index extension_requests_task_idx on public.extension_requests (task_id);

create or replace function public.request_extension(p_task uuid, p_new_due timestamptz, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.tasks; v_id uuid;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found or t.assignee_id is distinct from auth.uid() then
    raise exception 'only the assignee can ask for more time';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'COMMENT_REQUIRED'; end if;
  insert into public.extension_requests (task_id, requested_by, new_due_at, reason)
  values (p_task, auth.uid(), p_new_due, p_reason) returning id into v_id;
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (p_task, t.project_id, auth.uid(), 'extension_asked', p_new_due::text);
  return v_id;
end $$;

create or replace function public.decide_extension(p_request uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r public.extension_requests; t public.tasks;
begin
  select * into r from public.extension_requests where id = p_request and status = 'pending';
  if not found then raise exception 'Request not found'; end if;
  select * into t from public.tasks where id = r.task_id;
  if not public.can_manage_task_row(t) then
    raise exception 'only the person who gave the task can decide';
  end if;
  update public.extension_requests
     set status = case when p_approve then 'approved' else 'declined' end,
         decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if p_approve then
    update public.tasks set due_at = r.new_due_at where id = r.task_id;
  end if;
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (r.task_id, t.project_id, auth.uid(), case when p_approve then 'extension_approved' else 'extension_declined' end,
          r.new_due_at::text);
end $$;

create or replace function public.acknowledge_task(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.tasks set acknowledged_at = coalesce(acknowledged_at, now())
   where id = p_task and assignee_id = auth.uid() and deleted_at is null;
  if not found then raise exception 'only the assignee can confirm'; end if;
end $$;

-- ---------------------------------------------------------------------
--  Row Level Security
-- ---------------------------------------------------------------------
alter table public.task_deliverables  enable row level security;
alter table public.extension_requests enable row level security;

create policy del_read on public.task_deliverables for select to authenticated
  using (public.can_see_task(task_id));
create policy del_insert on public.task_deliverables for insert to authenticated
  with check (created_by = auth.uid()
              and exists (select 1 from public.tasks t where t.id = task_id and t.assignee_id = auth.uid()));
create policy del_delete on public.task_deliverables for delete to authenticated
  using (created_by = auth.uid());

create policy ext_read on public.extension_requests for select to authenticated
  using (public.can_see_task(task_id));

-- Tagged people may add their own checklist steps.
drop policy chk_insert on public.checklist_items;
create policy chk_insert on public.checklist_items for insert to authenticated
  with check (public.can_see_task(task_id));

grant select, insert, update, delete on public.task_deliverables, public.extension_requests to authenticated;
grant execute on all functions in schema public to authenticated;


-- ===== migrations/0005_free_requests.sql =====
-- =====================================================================
--  CVI Tasks v0.1 — free people and requests
--
--  Free = no open task due within the next 2 days (a late open task
--  counts as work), or the person tapped "I'm free". Managers see the list.
--  A request ("I need site photos") turns into a task when accepted.
-- =====================================================================

alter table public.profiles add column free_since timestamptz;

create or replace function public.mark_me_free()
returns void language sql security definer set search_path = public as $$
  update public.profiles set free_since = coalesce(free_since, now()) where id = auth.uid() and active
$$;

-- Getting a task ends "I'm free".
create or replace function public.task_clears_free()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    update public.profiles set free_since = null where id = new.assignee_id and free_since is not null;
  end if;
  return new;
end $$;
create trigger tasks_clear_free after insert or update on public.tasks
  for each row execute function public.task_clears_free();

create or replace function public.free_people(p_at timestamptz default now())
returns table (profile_id uuid, reason text)
language sql stable security definer set search_path = public as $$
  select p.id, case when p.free_since is not null then 'asked' else 'no_tasks' end
    from public.profiles p
   where public.is_manager_any()
     and p.active and p.role::text in ('manager','member')
     and (p.free_since is not null or not exists (
           select 1 from public.tasks t
            where t.assignee_id = p.id and t.deleted_at is null and t.status <> 'done'
              and (t.due_at is null or t.due_at <= p_at + interval '2 days')))
   order by p.full_name
$$;

-- ---------------------------------------------------------------------
--  Requests
-- ---------------------------------------------------------------------
create table public.requests (
  id              uuid primary key default gen_random_uuid(),
  from_id         uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  to_id           uuid not null references public.profiles(id) on delete cascade,
  title           text not null check (length(trim(title)) > 0),
  note            text,
  link            text,
  attachment_path text,              -- storage: request-files/<request id>/<file>
  needed_by       timestamptz not null,
  status          text not null default 'open' check (status in ('open','accepted','declined')),
  reply           text,
  task_id         uuid references public.tasks(id) on delete set null,
  created_at      timestamptz not null default now(),
  answered_at     timestamptz,
  check (from_id <> to_id)
);
create index requests_to_idx on public.requests (to_id) where status = 'open';

create or replace function public.accept_request(p_request uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.requests; v_task uuid;
begin
  select * into r from public.requests where id = p_request and status = 'open';
  if not found or r.to_id <> auth.uid() then raise exception 'only the receiver can answer this request'; end if;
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

create or replace function public.decline_request(p_request uuid, p_reply text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_reply), '') = '' then raise exception 'COMMENT_REQUIRED'; end if;
  update public.requests set status = 'declined', reply = p_reply, answered_at = now()
   where id = p_request and status = 'open' and to_id = auth.uid();
  if not found then raise exception 'only the receiver can answer this request'; end if;
end $$;

alter table public.requests enable row level security;
create policy req_read on public.requests for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid() or public.is_top());
create policy req_insert on public.requests for insert to authenticated
  with check (from_id = auth.uid() and status = 'open' and task_id is null);
-- Only the sender may edit an open request; answers go through accept/decline.
create policy req_update on public.requests for update to authenticated
  using (from_id = auth.uid() and status = 'open') with check (from_id = auth.uid() and status = 'open' and task_id is null);
create policy req_delete on public.requests for delete to authenticated
  using (from_id = auth.uid() and status = 'open');

-- Files on requests: request-files/<request id>/<file name>
insert into storage.buckets (id, name, public) values ('request-files', 'request-files', false)
on conflict (id) do nothing;
create policy request_files_read on storage.objects for select to authenticated
  using (bucket_id = 'request-files' and exists (
    select 1 from public.requests r where r.id::text = (storage.foldername(name))[1]
      and (r.from_id = auth.uid() or r.to_id = auth.uid() or public.is_top())));
create policy request_files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'request-files' and exists (
    select 1 from public.requests r where r.id::text = (storage.foldername(name))[1] and r.from_id = auth.uid()));

grant select, insert, update, delete on public.requests to authenticated;
grant execute on all functions in schema public to authenticated;


-- ===== migrations/0006_projects_rounds_pause.sql =====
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


-- ===== migrations/0007_summary_activity.sql =====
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


-- ===== migrations/0008_push_reminders.sql =====
-- =====================================================================
--  CVI Tasks v0.1 — notifications, reminders and the morning summary.
--
--  Every notification is a row in public.notifications. A Supabase
--  Database Webhook on INSERT calls the send-push Edge Function with the
--  row id, which pushes it to the person's phones and PCs.
--  pg_cron runs queue_reminders(now()) every 15 minutes (see
--  supabase/README-functions.md). Baghdad time; nothing on Friday.
-- =====================================================================

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  language   text not null default 'ar' check (language in ('ar','en')),
  created_at timestamptz not null default now()
);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  task_id    uuid references public.tasks(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  detail     text,
  url        text,
  created_at timestamptz not null default now(),
  pushed_at  timestamptz,
  read_at    timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- One reminder per person, kind and reference (task@day, or a day for summaries).
create table public.reminders_sent (
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind    text not null,
  ref     text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, ref)
);

create or replace function public.notify(p_user uuid, p_kind text, p_task uuid default null, p_detail text default null,
                                         p_project uuid default null, p_url text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, task_id, project_id, detail, url)
  select p_user, p_kind, p_task, p_project, p_detail, p_url
   where p_user is not null and exists (select 1 from public.profiles where id = p_user and active)
$$;

-- Replaces the 0006 stub (same parameters).
create or replace function public.notify_event(p_user uuid, p_title text, p_body text, p_url text)
returns void language sql security definer set search_path = public as $$
  select public.notify(p_user, p_title, null, p_body, null, p_url)
$$;

-- ---------------------------------------------------------------------
--  Event notifications
-- ---------------------------------------------------------------------
create or replace function public.notify_task_assigned()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and new.assignee_id is distinct from coalesce(auth.uid(), new.given_by)
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform public.notify(new.assignee_id, 'assigned', new.id);
  end if;
  return new;
end $$;
create trigger tasks_notify_assigned after insert or update on public.tasks
  for each row execute function public.notify_task_assigned();

create or replace function public.notify_tagged()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from new.added_by then perform public.notify(new.user_id, 'tagged', new.task_id); end if;
  return new;
end $$;
create trigger task_people_notify after insert on public.task_people
  for each row execute function public.notify_tagged();

-- "I'm free" goes to the managers of the person's teams and to the top manager(s).
create or replace function public.notify_free()
returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if new.free_since is not null and old.free_since is null then
    for v in
      select l.manager_id from public.profile_labels pl join public.labels l on l.id = pl.label_id
       where pl.profile_id = new.id and l.manager_id is not null
      union
      select id from public.profiles where role::text = 'top_manager' and active
    loop
      if v <> new.id then perform public.notify(v, 'free', null, new.full_name); end if;
    end loop;
  end if;
  return new;
end $$;
create trigger profiles_notify_free after update on public.profiles
  for each row execute function public.notify_free();

create or replace function public.notify_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.to_id, 'request', null, new.title, null, '/requests');
  elsif new.status is distinct from old.status then
    perform public.notify(new.from_id, 'request_' || new.status, new.task_id, new.title, null, '/requests');
  end if;
  return new;
end $$;
create trigger requests_notify after insert or update on public.requests
  for each row execute function public.notify_request();

create or replace function public.notify_extension()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_giver uuid;
begin
  if tg_op = 'INSERT' then
    select given_by into v_giver from public.tasks where id = new.task_id;
    perform public.notify(v_giver, 'extension_asked', new.task_id, new.reason);
  elsif new.status is distinct from old.status then
    perform public.notify(new.requested_by, 'extension_' || new.status, new.task_id);
  end if;
  return new;
end $$;
create trigger extension_notify after insert or update on public.extension_requests
  for each row execute function public.notify_extension();

create or replace function public.notify_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_assignee uuid;
begin
  select assignee_id into v_assignee from public.tasks where id = new.task_id;
  if v_assignee is distinct from new.reviewer_id then
    perform public.notify(v_assignee, case new.decision when 'approved' then 'approved' else 'returned' end, new.task_id, new.comment);
  end if;
  return new;
end $$;
create trigger reviews_notify after insert on public.reviews
  for each row execute function public.notify_review();

-- ---------------------------------------------------------------------
--  Reminders
-- ---------------------------------------------------------------------
-- Which reminders are due at p_at (without the "already sent" filter).
create or replace function public.due_reminders(p_at timestamptz)
returns table (user_id uuid, task_id uuid, kind text)
language sql stable security definer set search_path = public as $$
  with clock as (
    select (p_at at time zone 'Asia/Baghdad')::date as d,
           (p_at at time zone 'Asia/Baghdad')::time >= time '08:00' as morning
  ), t as (
    select x.id, x.assignee_id, x.given_by, x.due_at, (x.due_at at time zone 'Asia/Baghdad')::date as due_d
      from public.tasks x
     where x.deleted_at is null and x.status <> 'done' and x.assignee_id is not null and x.due_at is not null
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

-- Queue due reminders, the morning summary and the monthly backup note, once each.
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
         where x.deleted_at is null and x.status <> 'done'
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
               select 1 from public.tasks t where t.assignee_id = p.id and t.deleted_at is null and t.status <> 'done'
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

-- A device belongs to whoever signed in on it last, in their language.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_language text)
returns void language sql security definer set search_path = public as $$
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, language)
  select auth.uid(), p_endpoint, p_p256dh, p_auth, case when p_language = 'en' then 'en' else 'ar' end
   where auth.uid() is not null
  on conflict (endpoint) do update
     set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, language = excluded.language
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------
--  Row Level Security
-- ---------------------------------------------------------------------
alter table public.push_subscriptions enable row level security;
alter table public.notifications      enable row level security;
alter table public.reminders_sent     enable row level security;

create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy note_read on public.notifications for select to authenticated using (user_id = auth.uid());
create policy note_mark on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, update on public.notifications to authenticated;
revoke execute on function public.queue_reminders(timestamptz) from authenticated;
revoke execute on function public.due_reminders(timestamptz) from authenticated;


-- ===== migrations/0009_review_fixes.sql =====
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


-- ===== migrations/0010_realtime.sql =====
-- =====================================================================
--  CVI Tasks v0.1 — live updates.
--  Every table the screens read announces its changes (Supabase Realtime),
--  so open screens refresh by themselves. Row-level security still decides
--  who receives what. Safe to run twice; does nothing without Realtime.
-- =====================================================================
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['tasks','task_people','projects','project_rounds','requests','comments',
                           'checklist_items','task_deliverables','extension_requests','task_labels','profiles'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute 'alter publication ' || 'supabase_realtime add table public.' || quote_ident(t);
    end if;
  end loop;
end $$;


-- ===== migrations/0011_team_tasks.sql =====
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


-- ===== migrations/0012_daily_weekly.sql =====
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


-- ===== migrations/0013_no_requests_richer_summary.sql =====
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


-- ===== migrations/0014_services_type.sql =====
-- =====================================================================
--  0014 — "Services" project type  (2026-12-06)
--
--  The office's project list (P:\CVI\CVI_SOW_Tracker.xlsx) sorts work
--  into Residential, Commercial, Industrial and Services. The app had no
--  Services type (schools, parks, clinics, government buildings).
--
--  Run this ALONE first: Postgres can't use a new enum value in the
--  same paste that adds it.
-- =====================================================================

alter type public.project_type add value if not exists 'services';


-- ===== migrations/0015_admin_create_account.sql =====
-- =====================================================================
--  0015 — Admin creates logins inside the database  (2026-12-06)
--
--  The People page used to call Supabase Auth's sign-up with
--  <username>@cvi-tasks.local. Supabase Auth now refuses that address
--  ("Email address ... is invalid"), so no new account could be made.
--  The login address itself still works for signing in; only sign-up
--  checks it. This function makes the login the way the seed does:
--  invite + auth user + identity, no e-mail sent. Admin only.
-- =====================================================================

create or replace function public.admin_create_account(
  p_username text, p_full_name text, p_role public.user_role,
  p_department uuid, p_phone text, p_password text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_username text := lower(trim(p_username));
  v_email    text := v_username || '@cvi-tasks.local';
  v_id       uuid := gen_random_uuid();
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if v_username !~ '^[a-z0-9._-]+$' then raise exception 'Username can only use a-z, 0-9, dot, dash'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  if exists (select 1 from auth.users where email = v_email) then
    raise exception 'Username % is already taken', v_username;
  end if;

  insert into public.invites (username, full_name, role, department_id, phone)
  values (v_username, coalesce(nullif(trim(p_full_name), ''), v_username), coalesce(p_role, 'member'), p_department, p_phone)
  on conflict (username) do update set full_name = excluded.full_name, role = excluded.role,
    department_id = excluded.department_id, phone = excluded.phone;

  insert into public.account_passwords (username, password) values (v_username, p_password)
  on conflict (username) do update set password = excluded.password, updated_at = now();

  -- handle_new_user() turns the invite into the profile.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(p_password, gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  return v_id;
end $$;

-- ---------------------------------------------------------------------
--  Permissions (the same list as 0013, plus admin_create_account)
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
  public.update_my_settings(text, text, text), public.admin_set_password(uuid, text),
  public.admin_create_account(text, text, public.user_role, uuid, text, text)
to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0016_managers_see_all.sql =====
-- 0016: lower managers (Adel, Reda) get the same reach as the top manager (owner's call, 2026-12-08).
--
--   * see every task and every project
--   * edit any task's details, approve or send back any task
--   * give tasks to anyone (the top manager and admin included)
--   * run any project (phases, columns, close, pause)
--
-- All of these rules read public.is_top(), so widening it to include 'manager' is the whole change.
-- Not changed: the People page and passwords stay admin-only (is_admin), the weekly report and the
-- morning / Thursday notifications keep their own role lists, and "I have no work" still goes to
-- the team manager and the top manager.

create or replace function public.is_top() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role()::text in ('admin','top_manager','manager'), false)
$$;

grant execute on function public.is_top() to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0017_deleted_by.sql =====
-- 0017: the Trash page shows who deleted each task or project.
-- deleted_by is stamped by the database at the moment deleted_at is set, and cleared on restore,
-- so nobody can fake it from the app.

alter table public.tasks    add column if not exists deleted_by uuid references public.profiles(id) on delete set null;
alter table public.projects add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

create or replace function public.stamp_deleted_by() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    new.deleted_by := auth.uid();
  elsif new.deleted_at is null then
    new.deleted_by := null;
  else
    new.deleted_by := old.deleted_by;
  end if;
  return new;
end $$;

drop trigger if exists tasks_stamp_deleted_by on public.tasks;
create trigger tasks_stamp_deleted_by before update of deleted_at, deleted_by on public.tasks
  for each row execute function public.stamp_deleted_by();

drop trigger if exists projects_stamp_deleted_by on public.projects;
create trigger projects_stamp_deleted_by before update of deleted_at, deleted_by on public.projects
  for each row execute function public.stamp_deleted_by();

revoke execute on function public.stamp_deleted_by() from public, anon, authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0018_overtime.sql =====
-- 0018: overtime. Someone doing a task can say "I worked overtime on this today" (owner's ask, 2026-12-08).
--
--   * one row per person, task and day: the hours (0.5 to 12) and an optional note
--   * only a doer of the task can log it, only for themself, and only for the last 7 days
--     (so "yesterday" works when they log it the next morning), never a future day
--   * everyone who can see the task sees its overtime (managers see every task since 0016)

create table if not exists public.task_overtime (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  day        date not null default (now() at time zone 'Asia/Baghdad')::date,
  hours      numeric(3,1) not null check (hours >= 0.5 and hours <= 12),
  note       text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (task_id, user_id, day)
);
create index if not exists task_overtime_user_day_idx on public.task_overtime (user_id, day);

create or replace function public.overtime_day_ok(p_day date) returns boolean
language sql stable set search_path = public as $$
  select p_day <= (now() at time zone 'Asia/Baghdad')::date
     and p_day >= (now() at time zone 'Asia/Baghdad')::date - 7
$$;
grant execute on function public.overtime_day_ok(date) to authenticated;

alter table public.task_overtime enable row level security;

drop policy if exists overtime_read on public.task_overtime;
create policy overtime_read on public.task_overtime for select to authenticated
  using (user_id = auth.uid() or public.can_see_task(task_id));

drop policy if exists overtime_add on public.task_overtime;
create policy overtime_add on public.task_overtime for insert to authenticated
  with check (user_id = auth.uid() and public.is_doer(task_id) and public.overtime_day_ok(day));

drop policy if exists overtime_change on public.task_overtime;
create policy overtime_change on public.task_overtime for update to authenticated
  using (user_id = auth.uid() and public.overtime_day_ok(day))
  with check (user_id = auth.uid() and public.is_doer(task_id) and public.overtime_day_ok(day));

drop policy if exists overtime_remove on public.task_overtime;
create policy overtime_remove on public.task_overtime for delete to authenticated
  using (user_id = auth.uid() and public.overtime_day_ok(day));

grant select, insert, update, delete on public.task_overtime to authenticated;

-- Open task windows refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_overtime') then
    execute 'alter publication ' || 'supabase_realtime add table public.task_overtime';
  end if;
end $$;

notify pgrst, 'reload schema';


-- ===== migrations/0019_folders_subtasks.sql =====
-- 0019: pCloud folder on projects and tasks, and sub-tasks visible to the people doing the parent task.
--
--   * projects.folder_path: where the project lives in pCloud (e.g. P:\Meow City). Set once on the project.
--   * tasks.folder_path: where THIS task's files are (a folder path, or a pCloud share link). New tasks start
--     from the project's folder. Only the giver or a manager changes it, like the other task details.
--   * Sub-tasks: until now a sub-task was visible only to the people named on it, so the employee doing the
--     parent task often could not see the sub-tasks the manager added. Anyone who can see the parent through
--     being on it (creator, giver, doer, owner, tagged) now sees its sub-tasks too.

alter table public.projects add column if not exists folder_path text
  check (folder_path is null or length(folder_path) <= 500);
alter table public.tasks add column if not exists folder_path text
  check (folder_path is null or length(folder_path) <= 500);

-- Same as 0011, with the folder added to the details only a manager or the giver may change.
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
    if (new.assignee_id, new.given_by, new.required_deliverables, new.required_file_types, new.folder_path)
       is distinct from (old.assignee_id, old.given_by, old.required_deliverables, old.required_file_types, old.folder_path) then
      raise exception 'Only the task owner or a manager can edit task details';
    end if;
  end if;
  return new;
end $$;

-- Same as 0011, plus: you also see the sub-tasks of a task you are on.
create or replace function public.can_see_task_row(t public.tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.is_top()
    or t.created_by  = auth.uid()
    or t.given_by    = auth.uid()
    or t.assignee_id = auth.uid()
    or t.reviewer_id = auth.uid()
    or exists (select 1 from public.task_people p where p.task_id = t.id and p.user_id = auth.uid())
    or exists (select 1 from public.task_team m where m.task_id = t.id and m.user_id = auth.uid())
    or (t.parent_id is not null and exists (
         select 1 from public.tasks pt
          where pt.id = t.parent_id and pt.deleted_at is null
            and (pt.created_by = auth.uid() or pt.given_by = auth.uid() or pt.assignee_id = auth.uid()
                 or pt.reviewer_id = auth.uid()
                 or exists (select 1 from public.task_people p where p.task_id = pt.id and p.user_id = auth.uid())
                 or exists (select 1 from public.task_team m where m.task_id = pt.id and m.user_id = auth.uid())))))
$$;

notify pgrst, 'reload schema';


-- ===== migrations/0020_folder_id.sql =====
-- 0020: the pCloud folder id, saved when a folder is picked inside the app (see src/lib/pcloud.ts).
-- folder_path stays the readable path (P:\Meow City\03 Design); folder_id lets "Open in pCloud" go
-- straight to the folder in pCloud's website. Typing a path by hand clears the id.
-- Like folder_path, only a manager or the giver may change it.

alter table public.projects add column if not exists folder_id bigint;
alter table public.tasks    add column if not exists folder_id bigint;

-- Same as 0019, with folder_id in the locked details.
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
    if (new.assignee_id, new.given_by, new.required_deliverables, new.required_file_types, new.folder_path, new.folder_id)
       is distinct from (old.assignee_id, old.given_by, old.required_deliverables, old.required_file_types, old.folder_path, old.folder_id) then
      raise exception 'Only the task owner or a manager can edit task details';
    end if;
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';


-- ===== migrations/0021_pcloud_company.sql =====
-- 0021: pCloud for the whole company, and pCloud files on tasks (owner's call 2026-12-09, option A).
--
--   * The admin connects pCloud ONCE. The key is kept in pcloud_config, which nobody can read from the
--     app: no policies, no grants. Only the `pcloud` Edge Function (service role) reads it, so being
--     signed in to CVI Tasks is enough to browse, and no employee's browser ever holds the key.
--   * The admin can make one folder the top: browsing and downloads stay inside it.
--   * task_pcloud_files: the files a giver picked for a task (several, from several folders).
--     Whoever can see the task sees them; whoever can manage it (giver, managers) adds / removes.
-- See docs/superpowers/specs/2026-12-09-pcloud-company-files-design.md.

create table if not exists public.pcloud_config (
  id            int primary key default 1 check (id = 1),
  token         text not null,
  host          text not null default 'api.pcloud.com' check (host in ('api.pcloud.com', 'eapi.pcloud.com')),
  top_folder_id bigint not null default 0,
  top_path      text,
  connected_by  uuid references public.profiles(id) on delete set null,
  connected_at  timestamptz not null default now()
);
alter table public.pcloud_config enable row level security;
revoke all on public.pcloud_config from public, anon, authenticated;

create or replace function public.admin_set_pcloud(p_token text, p_host text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if coalesce(length(trim(p_token)), 0) < 10 then raise exception 'Invalid pCloud token'; end if;
  insert into public.pcloud_config (id, token, host, connected_by)
  values (1, trim(p_token), coalesce(nullif(p_host, ''), 'api.pcloud.com'), auth.uid())
  on conflict (id) do update set token = excluded.token, host = excluded.host,
    connected_by = excluded.connected_by, connected_at = now();
end $$;

create or replace function public.admin_set_pcloud_top(p_folder_id bigint, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  update public.pcloud_config
     set top_folder_id = coalesce(p_folder_id, 0),
         top_path = case when coalesce(p_folder_id, 0) = 0 then null else nullif(trim(p_path), '') end
   where id = 1;
  if not found then raise exception 'pCloud is not connected'; end if;
end $$;

create or replace function public.admin_disconnect_pcloud()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  delete from public.pcloud_config where id = 1;
end $$;

-- What everyone may know: is it connected, where is the top, since when. Never the token.
create or replace function public.pcloud_status()
returns table (connected boolean, top_folder_id bigint, top_path text, connected_at timestamptz)
language sql stable security definer set search_path = public as $$
  select true, c.top_folder_id, c.top_path, c.connected_at from public.pcloud_config c where c.id = 1
  union all
  select false, 0::bigint, null::text, null::timestamptz where not exists (select 1 from public.pcloud_config)
$$;

revoke all on function public.admin_set_pcloud(text, text), public.admin_set_pcloud_top(bigint, text),
  public.admin_disconnect_pcloud(), public.pcloud_status() from public, anon;
grant execute on function public.admin_set_pcloud(text, text), public.admin_set_pcloud_top(bigint, text),
  public.admin_disconnect_pcloud(), public.pcloud_status() to authenticated;

-- Files picked for a task.
create table if not exists public.task_pcloud_files (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  file_id    bigint not null,
  name       text not null check (length(name) between 1 and 300),
  path       text not null check (length(path) <= 1000),
  ext        text not null default '' check (length(ext) <= 12),
  size       bigint not null default 0 check (size >= 0),
  added_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (task_id, file_id)
);
create index if not exists task_pcloud_files_task_idx on public.task_pcloud_files (task_id);

alter table public.task_pcloud_files enable row level security;

drop policy if exists pcloud_files_read on public.task_pcloud_files;
create policy pcloud_files_read on public.task_pcloud_files for select to authenticated
  using (public.can_see_task(task_id));

drop policy if exists pcloud_files_add on public.task_pcloud_files;
create policy pcloud_files_add on public.task_pcloud_files for insert to authenticated
  with check (public.can_manage_task(task_id) and added_by = auth.uid());

drop policy if exists pcloud_files_remove on public.task_pcloud_files;
create policy pcloud_files_remove on public.task_pcloud_files for delete to authenticated
  using (public.can_manage_task(task_id));

grant select, insert, delete on public.task_pcloud_files to authenticated;

-- Open task windows refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_pcloud_files') then
    execute 'alter publication ' || 'supabase_realtime add table public.task_pcloud_files';
  end if;
end $$;

notify pgrst, 'reload schema';


-- ===== migrations/0022_extension_set_date.sql =====
-- 0022: answering "more time" with the manager's own date (owner's call 2026-12-09).
-- Besides approve / decline, whoever can manage the task may set a different deadline. The request
-- is closed as 'changed', the task's deadline becomes that date, and the person who asked is told.

alter table public.extension_requests add column if not exists set_due_at timestamptz;
alter table public.extension_requests drop constraint if exists extension_requests_status_check;
alter table public.extension_requests add constraint extension_requests_status_check
  check (status in ('pending', 'approved', 'declined', 'changed'));

create or replace function public.set_extension_date(p_request uuid, p_due timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare r public.extension_requests; t public.tasks;
begin
  select * into r from public.extension_requests where id = p_request and status = 'pending';
  if not found then raise exception 'Request not found'; end if;
  select * into t from public.tasks where id = r.task_id;
  if not public.can_manage_task_row(t) then
    raise exception 'only the person who gave the task can decide';
  end if;
  if p_due is null or p_due <= now() then raise exception 'The new deadline must be in the future'; end if;
  update public.extension_requests
     set status = 'changed', set_due_at = p_due, decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  update public.tasks set due_at = p_due where id = r.task_id;
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (r.task_id, t.project_id, auth.uid(), 'extension_changed', p_due::text);
end $$;

revoke all on function public.set_extension_date(uuid, timestamptz) from public, anon;
grant execute on function public.set_extension_date(uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0023_pcloud_index.sql =====
-- 0023: a copy of the pCloud folder tree, so the picker opens folders at once and can search
-- everywhere (round 2, step 2). Names, types, sizes and dates only; the files stay in pCloud.
--
--   * Only the `pcloud` Edge Function (service role) writes it: it refreshes a folder whenever someone
--     opens it, and re-reads the whole top folder at most once a day.
--   * Anyone signed in may read the part inside the admin's top folder (the admin: all of it).
--   * path is from the pCloud root, like the P: drive: '/Meow City/03 Design/Plan.rvt'.

create table if not exists public.pcloud_items (
  kind      text not null check (kind in ('folder', 'file')),
  item_id   bigint not null,
  parent_id bigint,
  name      text not null,
  ext       text not null default '',
  size      bigint not null default 0,
  modified  timestamptz,
  path      text not null,
  seen_at   timestamptz not null default now(),
  primary key (kind, item_id)
);
create index if not exists pcloud_items_parent_idx on public.pcloud_items (parent_id);
create index if not exists pcloud_items_path_idx on public.pcloud_items (path text_pattern_ops);
create index if not exists pcloud_items_ext_idx on public.pcloud_items (ext);

-- Where the top folder is, as a pCloud path ('/Projects'), and when the whole tree was last read.
alter table public.pcloud_config add column if not exists top_cloud_path text;
alter table public.pcloud_config add column if not exists indexed_at timestamptz;

-- The top as a path: '/' for the whole pCloud, null while not known yet (the function fills it in).
create or replace function public.pcloud_top_path() returns text
language sql stable security definer set search_path = public as $$
  select case when c.top_folder_id = 0 then '/' else c.top_cloud_path end from public.pcloud_config c where c.id = 1
$$;

create or replace function public.pcloud_visible(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
    public.is_admin()
    or coalesce((select t = '/' or p_path = t or left(p_path, length(t) + 1) = t || '/'
                 from (select public.pcloud_top_path() as t) x), false))
$$;

alter table public.pcloud_items enable row level security;
drop policy if exists pcloud_items_read on public.pcloud_items;
create policy pcloud_items_read on public.pcloud_items for select to authenticated
  using (public.pcloud_visible(path));
revoke all on public.pcloud_items from public, anon, authenticated;
grant select on public.pcloud_items to authenticated;

-- Setting the top now also records its pCloud path.
drop function if exists public.admin_set_pcloud_top(bigint, text);
create or replace function public.admin_set_pcloud_top(p_folder_id bigint, p_path text, p_cloud_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  update public.pcloud_config
     set top_folder_id  = coalesce(p_folder_id, 0),
         top_path       = case when coalesce(p_folder_id, 0) = 0 then null else nullif(trim(p_path), '') end,
         top_cloud_path = case when coalesce(p_folder_id, 0) = 0 then '/' else nullif(trim(p_cloud_path), '') end,
         indexed_at     = null
   where id = 1;
  if not found then raise exception 'pCloud is not connected'; end if;
end $$;

-- Disconnecting forgets the copy too.
create or replace function public.admin_disconnect_pcloud()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  delete from public.pcloud_config where id = 1;
  delete from public.pcloud_items;
end $$;

-- Status now says where the top is as a pCloud path and when the tree was last read.
drop function if exists public.pcloud_status();
create or replace function public.pcloud_status()
returns table (connected boolean, top_folder_id bigint, top_path text, top_cloud_path text, indexed_at timestamptz, connected_at timestamptz)
language sql stable security definer set search_path = public as $$
  select true, c.top_folder_id, c.top_path, public.pcloud_top_path(), c.indexed_at, c.connected_at from public.pcloud_config c where c.id = 1
  union all
  select false, 0::bigint, null::text, null::text, null::timestamptz, null::timestamptz where not exists (select 1 from public.pcloud_config)
$$;

revoke all on function public.admin_set_pcloud_top(bigint, text, text), public.admin_disconnect_pcloud(),
  public.pcloud_status(), public.pcloud_top_path(), public.pcloud_visible(text) from public, anon;
grant execute on function public.admin_set_pcloud_top(bigint, text, text), public.admin_disconnect_pcloud(),
  public.pcloud_status(), public.pcloud_top_path(), public.pcloud_visible(text) to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0024_review_images.sql =====
-- 0024: "Send back for edits" can carry pictures: the reviewer marks up an image (circles, arrows, text)
-- and it goes back with the note. The pictures are ordinary task files (attachments) tied to the review
-- and to the comment the review writes, so the doer sees them under the note.

alter table public.attachments add column if not exists review_id uuid references public.reviews(id) on delete set null;
create index if not exists attachments_review_idx on public.attachments (review_id) where review_id is not null;

-- The same review as review_task(p_task, p_decision, p_comment), plus the reviewer's own uploaded pictures.
create or replace function public.review_task(p_task uuid, p_decision public.review_decision, p_comment text, p_images uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.tasks; r_id uuid; c_id uuid;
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
  values (p_task, auth.uid(), p_decision, p_comment) returning id into r_id;
  if coalesce(trim(p_comment), '') <> '' then
    insert into public.comments (task_id, author_id, body) values (p_task, auth.uid(), p_comment) returning id into c_id;
  end if;
  -- Only pictures this reviewer uploaded to this task.
  update public.attachments set review_id = r_id, comment_id = coalesce(c_id, comment_id)
   where id = any(coalesce(p_images, '{}'::uuid[])) and task_id = p_task and uploaded_by = auth.uid();
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (p_task, t.project_id, auth.uid(), 'reviewed', p_decision::text);
  update public.tasks
     set status = case p_decision when 'approved' then 'done'::public.task_status
                                  else 'in_progress'::public.task_status end
   where id = p_task;
  return r_id;
end $$;

revoke all on function public.review_task(uuid, public.review_decision, text, uuid[]) from public, anon;
grant execute on function public.review_task(uuid, public.review_decision, text, uuid[]) to authenticated;


-- ===== migrations/0025_handin_pcloud.sql =====
-- 0025: Hand-in through pCloud. When sending a task for review, the doer points at where the finished
-- work is (a pCloud folder and / or files, picked in the app) and may add a note for the reviewer.
-- The pCloud places are kept as deliverables of kind 'file' (so they count as "a file was handed in").

alter table public.task_deliverables
  add column if not exists pcloud_id        bigint,
  add column if not exists pcloud_is_folder boolean not null default false,
  add column if not exists path             text,
  add column if not exists name             text,
  add column if not exists ext              text,
  add column if not exists size             bigint;

alter table public.task_deliverables drop constraint if exists task_deliverables_check;
alter table public.task_deliverables add constraint task_deliverables_check
  check ((kind = 'link'   and coalesce(trim(link), '')   <> '')
      or (kind = 'answer' and coalesce(trim(answer), '') <> '')
      or (kind = 'file'   and (attachment_id is not null or coalesce(trim(link), '') <> '' or pcloud_id is not null)));

-- The latest hand-in note, for the reviewer (the history keeps every one as a comment).
alter table public.tasks
  add column if not exists handin_note  text,
  add column if not exists handed_in_at timestamptz;

-- Hand in: save the pCloud places and the note, then send for review (or finish, when no review is needed).
-- p_items: [{ "id": 123, "folder": true|false, "path": "P:\\…", "name": "…", "ext": "rvt", "size": 0 }, …]
create or replace function public.hand_in(p_task uuid, p_note text, p_items jsonb default '[]'::jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare t public.tasks; it jsonb; next_status public.task_status; note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found then raise exception 'Task not found'; end if;
  if auth.uid() is null or not (public.is_doer(p_task) or public.can_manage_task_row(t)) then
    raise exception 'only the assignee can hand in';
  end if;
  if t.status in ('in_review', 'done') then raise exception 'ALREADY_HANDED_IN'; end if;

  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if (it->>'id') is null or coalesce(trim(it->>'path'), '') = '' then continue; end if;
    -- The same place handed in again is kept once.
    if exists (select 1 from public.task_deliverables d where d.task_id = p_task and d.pcloud_id = (it->>'id')::bigint
               and d.pcloud_is_folder = coalesce((it->>'folder')::boolean, false)) then continue; end if;
    insert into public.task_deliverables (task_id, kind, pcloud_id, pcloud_is_folder, path, name, ext, size, created_by)
    values (p_task, 'file', (it->>'id')::bigint, coalesce((it->>'folder')::boolean, false), it->>'path',
            nullif(it->>'name', ''), nullif(lower(it->>'ext'), ''), nullif(it->>'size', '')::bigint, auth.uid());
  end loop;

  update public.tasks set handin_note = note, handed_in_at = now() where id = p_task;
  if note is not null then
    insert into public.comments (task_id, author_id, body) values (p_task, auth.uid(), note);
  end if;

  next_status := case when t.approval_required then 'in_review'::public.task_status else 'done'::public.task_status end;
  update public.tasks set status = next_status where id = p_task;   -- the status rules check what is still missing
  return next_status::text;
end $$;

revoke all on function public.hand_in(uuid, text, jsonb) from public, anon;
grant execute on function public.hand_in(uuid, text, jsonb) to authenticated;


-- ===== migrations/0026_task_chat.sql =====
-- 0026: Chat in every task (replaces the comment thread). The comments table carries the messages:
--   * a reply points at the message it answers (parent_id, now any message, shown as a quote)
--   * #file tags: the task files a message names (file_refs), so the chip opens the right file
--   * pictures sent in the chat are task files tied to the message (attachments.comment_id)
--   * a message may be only a picture, so the body may be empty
--   * whoever is @mentioned gets a notification

alter table public.comments drop constraint if exists comments_body_check;
alter table public.comments add constraint comments_body_check check (length(body) <= 8000);
alter table public.comments add column if not exists file_refs jsonb not null default '[]'::jsonb;
alter table public.comments drop constraint if exists comments_file_refs_check;
alter table public.comments add constraint comments_file_refs_check check (jsonb_typeof(file_refs) = 'array');

-- Is this person part of the task (or someone who sees every task)?
create or replace function public.on_task(p_task uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.active and p.role::text in ('admin', 'top_manager'))
      or exists (select 1 from public.tasks t where t.id = p_task
                   and p_user in (t.created_by, t.given_by, t.assignee_id, t.reviewer_id))
      or exists (select 1 from public.task_team m where m.task_id = p_task and m.user_id = p_user)
      or exists (select 1 from public.task_people p where p.task_id = p_task and p.user_id = p_user)
$$;
revoke all on function public.on_task(uuid, uuid) from public, anon;
grant execute on function public.on_task(uuid, uuid) to authenticated;

-- Send one message: text, the message it replies to, mentions, file tags and pictures already uploaded
-- to the task by the sender. Returns the new message's id.
-- p_file_refs: [{ "kind": "attachment"|"pcloud", "id": "<uuid or pCloud file id>", "name": "…", "path": "P:\\…" }, …]
create or replace function public.send_message(p_task uuid, p_body text, p_reply_to uuid default null,
  p_mentions uuid[] default '{}', p_file_refs jsonb default '[]'::jsonb, p_images uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare c_id uuid; who uuid; body text := coalesce(p_body, ''); sender text; title text;
begin
  if auth.uid() is null or not public.can_see_task(p_task) then raise exception 'Task not found'; end if;
  if not public.task_is_live(p_task) then raise exception 'TASK_CLOSED'; end if;
  if trim(body) = '' and coalesce(array_length(p_images, 1), 0) = 0 then raise exception 'EMPTY_MESSAGE'; end if;
  if p_reply_to is not null and not exists (select 1 from public.comments where id = p_reply_to and task_id = p_task) then
    raise exception 'Reply not found';
  end if;

  insert into public.comments (task_id, author_id, body, parent_id, file_refs)
  values (p_task, auth.uid(), body, p_reply_to,
          case when jsonb_typeof(p_file_refs) = 'array' then p_file_refs else '[]'::jsonb end)
  returning id into c_id;

  -- Only pictures the sender uploaded to this task and not yet sent.
  update public.attachments set comment_id = c_id
   where id = any(coalesce(p_images, '{}')) and task_id = p_task and uploaded_by = auth.uid() and comment_id is null;

  select full_name into sender from public.profiles where id = auth.uid();
  select t.title into title from public.tasks t where t.id = p_task;
  foreach who in array coalesce(p_mentions, '{}') loop
    if who = auth.uid() or not exists (select 1 from public.profiles where id = who and active) then continue; end if;
    if public.on_task(p_task, who) then
      insert into public.comment_mentions (comment_id, user_id, task_id) values (c_id, who, p_task) on conflict do nothing;
      perform public.notify(who, 'mentioned', p_task, coalesce(sender, '') || '|' || coalesce(title, ''));
    elsif public.is_manager_any() then
      -- A manager's mention brings the person into the task (they are told they were added).
      perform public.tag_person(p_task, who);
      insert into public.comment_mentions (comment_id, user_id, task_id) values (c_id, who, p_task) on conflict do nothing;
    end if;
    -- A member's mention of someone outside the task reaches no one: they could not open it.
  end loop;
  return c_id;
end $$;

revoke all on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) to authenticated;

-- Pictures and reactions arrive live too.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['attachments', 'comment_reactions'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute 'alter publication ' || 'supabase_realtime add table public.' || quote_ident(t);
    end if;
  end loop;
end $$;


-- ===== migrations/0027_live_notifications.sql =====
-- ============================================================================
--  0027 — notifications arrive live in the app.
--
--  A mention already goes to the phone (send-push webhook on notifications).
--  With the table in Realtime, the open app also shows it at once. Row-level
--  security still applies: each person only receives their own rows.
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication ' || 'supabase_realtime add table public.notifications';
  end if;
end $$;


-- ===== migrations/0028_weekly_for_managers.sql =====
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


-- ===== migrations/0029_fast_summaries.sql =====
-- ============================================================================
--  0029 — the daily summary and weekly report stay fast as tasks pile up.
--
--  Same results as before (0013 office_summary, 0028 weekly_report). What changed:
--    * project counts are made in one pass over the tasks (group by), not one
--      pass per project; the "stalled" check runs once, not once per project
--    * the people doing a task are worked out only for the tasks that are shown,
--      not for every finished task ever
--    * closed rounds come from one join, not a function call per task
-- ============================================================================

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
        from with_doers where parent_id is null and created_at >= v_yfrom and created_at < v_yto and jsonb_array_length(doers) > 0), '[]'::jsonb),
    'finished_yesterday', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'doers', doers) order by completed_at)
        from with_doers where parent_id is null and status = 'done' and completed_at >= v_yfrom and completed_at < v_yto), '[]'::jsonb),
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
     where x.deleted_at is null and x.parent_id is null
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

-- ---------------------------------------------------------------------------
-- Per-project task counts for the Projects page. The app's task list now holds
-- only current work (open, or finished in the last 30 days), so the page asks
-- the database for the full counts instead of counting downloaded tasks.
-- Main tasks only (no sub-tasks), as the page always counted them.
-- security invoker: everyone gets counts of the tasks they may see.
-- ---------------------------------------------------------------------------
create or replace function public.project_task_counts()
returns table (project_id uuid, total int, done int, late int, last_change timestamptz)
language sql stable security invoker set search_path = public as $$
  select t.project_id,
         count(*)::int,
         count(*) filter (where t.status = 'done')::int,
         count(*) filter (where t.status <> 'done' and t.due_date < (now() at time zone 'Asia/Baghdad')::date)::int,
         max(t.updated_at)
    from public.tasks t
   where t.project_id is not null and t.parent_id is null and t.deleted_at is null
   group by t.project_id
$$;
grant execute on function public.project_task_counts() to authenticated;


-- ===== migrations/0030_delete_forever.sql =====
-- 0030: delete forever from the trash.
-- The admin and the top manager can delete trashed tasks and projects for good, one by one or
-- the whole trash at once, instead of waiting 30 days. Only rows already in the trash can go.
-- A task takes its sub-tasks, chat, checklist, files list and history with it (on delete cascade);
-- a project takes all its tasks. The function returns the storage paths of the files those
-- tasks held, and the app then removes the files themselves (the database cannot).
-- Safe to run again.

create or replace function public.can_delete_forever() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role()::text in ('admin', 'top_manager'), false)
$$;
grant execute on function public.can_delete_forever() to authenticated;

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

  -- Trashed tasks asked for, every task of the trashed projects asked for, and all their sub-tasks.
  with recursive pick as (
    select t.id from public.tasks t
     where t.deleted_at is not null and t.id = any(coalesce(p_tasks, '{}'))
    union
    select t.id from public.tasks t join public.projects p on p.id = t.project_id
     where p.deleted_at is not null and p.id = any(coalesce(p_projects, '{}'))
    union
    select c.id from public.tasks c join pick on c.parent_id = pick.id
  )
  select coalesce(array_agg(id), '{}') into v_ids from pick;

  select coalesce(array_agg(a.path), '{}') into v_paths
    from public.attachments a where a.task_id = any(v_ids);

  delete from public.tasks where id = any(v_ids);
  delete from public.projects where deleted_at is not null and id = any(coalesce(p_projects, '{}'));
  return v_paths;
end $$;

revoke all on function public.delete_forever(uuid[], uuid[]) from public;
grant execute on function public.delete_forever(uuid[], uuid[]) to authenticated;

-- The app removes the files of what was deleted for good: allow those two roles to.
drop policy if exists task_files_delete_forever on storage.objects;
create policy task_files_delete_forever on storage.objects for delete to authenticated
  using (bucket_id = 'task-files' and public.can_delete_forever());

notify pgrst, 'reload schema';


-- ===== migrations/0031_my_team.sql =====
-- 0031: team managers pick their own team (owner's call, 2026-12-13).
--
-- Adel runs the Office team and Reda the Site team (labels.manager_id). Until now only the
-- admin could put people in a team. Now a team's manager can add or remove members of their
-- own team themselves, from the "فريقي" page. Only active people with the member role can be
-- added this way; managers, the top manager and the admin stay the admin's job.
--
-- Nothing else changes: everyone keeps the right to give tasks as before (0016). The team is
-- used to group the lists (my team first), not to limit who can be given a task.

create or replace function public.manages_team(p_label uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.labels l where l.id = p_label and l.kind = 'team' and l.manager_id = auth.uid())
$$;

create or replace function public.is_plain_member(p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_profile and p.active and p.role::text = 'member')
$$;

revoke all on function public.manages_team(uuid), public.is_plain_member(uuid) from public;
grant execute on function public.manages_team(uuid), public.is_plain_member(uuid) to authenticated;

drop policy if exists pl_team_add on public.profile_labels;
create policy pl_team_add on public.profile_labels for insert to authenticated
  with check (public.manages_team(label_id) and public.is_plain_member(profile_id));

drop policy if exists pl_team_remove on public.profile_labels;
create policy pl_team_remove on public.profile_labels for delete to authenticated
  using (public.manages_team(label_id) and public.is_plain_member(profile_id));

notify pgrst, 'reload schema';


-- ===== migrations/0032_whatsapp.sql =====
-- ============================================================================
--  0032 — WhatsApp for a task given or a person added to a task.
--
--  send-push already receives every notification. For 'assigned' and 'tagged'
--  it now also sends a WhatsApp template message (Meta WhatsApp Cloud API) to
--  the person's phone from profiles.phone, and writes what happened here:
--  'sent', 'no phone', 'no task' or 'error …'. Empty while WhatsApp is not set up.
-- ============================================================================
alter table public.notifications add column if not exists whatsapp text;

comment on column public.notifications.whatsapp is
  'WhatsApp outcome for assigned/tagged: sent, no phone, no task, or error <status>: <reason>.';


-- ===== migrations/0033_managers_full_access.sql =====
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


-- ===== migrations/0034_upload_limits.sql =====
-- 0034: file size limits that match the Supabase plan, so uploads never stop by surprise
-- (owner's call, 2026-12-14).
--
-- Supabase free plan: 1 GB of files in all, 50 MB per file at most. The app keeps one file to
-- 10 MB (photos are shrunk first; big drawings go to pCloud as a link) and now:
--   * the storage buckets refuse anything over 10 MB themselves, not only the app;
--   * storage_usage() tells the app how full the 1 GB is, so it warns the managers early
--     and stops new uploads with a clear message just before the plan's limit.
-- Safe to run again.

update storage.buckets set file_size_limit = 10 * 1024 * 1024
 where id in ('task-files', 'request-files');

-- Bytes used by every stored file, and the plan's limit.
create or replace function public.storage_usage()
returns table (used_bytes bigint, limit_bytes bigint)
language sql stable security definer set search_path = public, storage as $$
  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)::bigint,
         (1024::bigint * 1024 * 1024)
    from storage.objects o
$$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0035_companies.sql =====
-- 0035: the companies the office always works with (owner's call, 2026-12-14).
--
-- A company can be set on a project (its tasks count for that company) and on any task
-- directly, for work that is not a project (a brochure, a portfolio). A task's company is its
-- own company, or else its project's company. The company page lists its projects and its
-- active and finished tasks.
--
-- Everyone signed in can read the list; the managers add, edit and archive companies.
-- Safe to run again.

create table if not exists public.companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 120),
  phone       text,
  notes       text,
  archived_at timestamptz,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists companies_name_idx on public.companies (lower(trim(name)));

alter table public.projects add column if not exists company_id uuid references public.companies(id) on delete set null;
alter table public.tasks    add column if not exists company_id uuid references public.companies(id) on delete set null;
create index if not exists projects_company_idx on public.projects (company_id);
create index if not exists tasks_company_idx on public.tasks (company_id);

alter table public.companies enable row level security;
drop policy if exists co_read on public.companies;
create policy co_read on public.companies for select to authenticated using (public.my_role() is not null);
drop policy if exists co_write on public.companies;
create policy co_write on public.companies for all to authenticated
  using (public.is_manager_any()) with check (public.is_manager_any());

grant select, insert, update, delete on public.companies to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0036_drafts_presets.sql =====
-- 0036: unlisted tasks (drafts) and presets (owner's call, 2026-12-14).
--
-- المسودات: a private place to prepare tasks before anyone sees them. A draft is only seen by
-- the person who made it; it is not a task yet, so it sends no notification and never shows
-- in lists, reports or summaries. Publishing turns it into a real task, given to the people
-- and with the deadline chosen then, in one step (publish_drafts). A published task's title
-- starts with its sub-section (or section): "Plan · Ground Floor".
--
-- القوالب (presets): a reusable list of work, like the villa drawing list
-- (section / sub-section / title, with who usually does each item). Applying a preset to a
-- project or company makes one draft per item, ready to check, date and publish.
-- The managers make and edit presets; everyone with a draft list can use them.
-- Safe to run again.

-- ---------------------------------------------------------------------
--  Drafts
-- ---------------------------------------------------------------------
create table if not exists public.task_drafts (
  id                    uuid primary key default gen_random_uuid(),
  created_by            uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  title                 text not null check (length(trim(title)) between 1 and 500),
  notes                 text,
  project_id            uuid references public.projects(id) on delete cascade,
  company_id            uuid references public.companies(id) on delete set null,
  section               text,
  sub_section           text,
  position              double precision not null default extract(epoch from now()),
  doers                 uuid[] not null default '{}',
  owners                uuid[] not null default '{}',
  due_at                timestamptz,
  priority              public.task_priority not null default 'medium',
  approval_required     boolean not null default true,
  required_deliverables text[] not null default '{}'
    check (required_deliverables <@ array['file','link','answer']),
  created_at            timestamptz not null default now()
);
create index if not exists task_drafts_mine_idx on public.task_drafts (created_by, position);

alter table public.task_drafts enable row level security;
drop policy if exists drafts_own on public.task_drafts;
create policy drafts_own on public.task_drafts for all to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid() and public.my_role() is not null);
grant select, insert, update, delete on public.task_drafts to authenticated;

-- Publish my drafts as real tasks. Doers / people in charge / deadline given here replace the
-- draft's own when not empty. Returns the new task ids in the drafts' order.
create or replace function public.publish_drafts(p_drafts uuid[], p_doers uuid[] default null,
                                                 p_owners uuid[] default null, p_due timestamptz default null)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  d public.task_drafts;
  v_doers uuid[]; v_owners uuid[]; v_due timestamptz; v_id uuid;
  v_ids uuid[] := '{}';
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Only signed-in staff can publish'; end if;
  for d in select * from public.task_drafts
            where id = any(coalesce(p_drafts, '{}')) and created_by = auth.uid()
            order by array_position(p_drafts, id)
  loop
    v_doers  := case when coalesce(array_length(p_doers, 1), 0) > 0 then p_doers else d.doers end;
    v_owners := case when coalesce(array_length(p_owners, 1), 0) > 0 then p_owners else d.owners end;
    v_due    := coalesce(p_due, d.due_at);
    if d.project_id is not null and not public.can_see_project(d.project_id) then
      raise exception 'Only people on the project can add tasks to it';
    end if;
    -- The usual rules still apply: who may be given work, and a deadline for someone else.
    insert into public.tasks (title, description, project_id, company_id, priority, due_at,
                              approval_required, required_deliverables, assignee_id, reviewer_id, created_by)
    -- "Plan · Ground Floor": the sub-section (or section) keeps the item readable outside the list.
    values (concat_ws(' · ', coalesce(nullif(trim(d.sub_section), ''), nullif(trim(d.section), '')), d.title),
            case when coalesce(trim(d.notes), '') = '' then null
                 else jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object(
                        'type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', d.notes))))) end,
            d.project_id, d.company_id, d.priority, v_due, d.approval_required, d.required_deliverables,
            v_doers[1], case when d.approval_required then coalesce(v_owners[1], auth.uid()) end, auth.uid())
    returning id into v_id;
    if coalesce(array_length(v_doers, 1), 0) > 1 or coalesce(array_length(v_owners, 1), 0) > 0 then
      perform public.set_task_team(v_id, v_doers, v_owners);
    end if;
    delete from public.task_drafts where id = d.id;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end $$;
revoke all on function public.publish_drafts(uuid[], uuid[], uuid[], timestamptz) from public, anon;
grant execute on function public.publish_drafts(uuid[], uuid[], uuid[], timestamptz) to authenticated;

-- ---------------------------------------------------------------------
--  Presets
-- ---------------------------------------------------------------------
-- items: [{ "section": "ARCHITECTURAL", "sub": "Plan", "title": "Ground Floor", "doers": [uuid…] }]
create table if not exists public.task_presets (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 120),
  items      jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.task_presets enable row level security;
drop policy if exists presets_read on public.task_presets;
create policy presets_read on public.task_presets for select to authenticated using (public.my_role() is not null);
drop policy if exists presets_write on public.task_presets;
create policy presets_write on public.task_presets for all to authenticated
  using (public.is_manager_any()) with check (public.is_manager_any());
grant select, insert, update, delete on public.task_presets to authenticated;

-- The office's villa drawing list, as the first preset (people are picked in the app).
insert into public.task_presets (name, items, created_by)
select 'Villa drawing list · قائمة مخططات الفيلا', jsonb_agg(jsonb_build_object('section', s, 'sub', sub, 'title', title, 'doers', '[]'::jsonb) order by n), null
from (values
  (1,  'ARCHITECTURAL', 'Mood board',  'House mood board idea for plan'),
  (2,  'ARCHITECTURAL', 'Mood board',  'Elevation mood board idea for plan'),
  (3,  'ARCHITECTURAL', 'Plan',        'Ground Floor'),
  (4,  'ARCHITECTURAL', 'Plan',        'First Floor'),
  (5,  'ARCHITECTURAL', 'Plan',        'Second Floor'),
  (6,  'ARCHITECTURAL', 'Plan',        'Furniture Layout (Furnished) Plan'),
  (7,  'ARCHITECTURAL', 'Façade',      'Façade'),
  (8,  'ARCHITECTURAL', 'Façade',      'First Shot'),
  (9,  'ARCHITECTURAL', 'Façade',      'Second Shot'),
  (10, 'ARCHITECTURAL', 'Façade',      'Third Shot'),
  (11, 'ARCHITECTURAL', 'Interior',    'Interior Design – Ground Floor'),
  (12, 'ARCHITECTURAL', 'Interior',    'Interior Design – First Floor'),
  (13, 'ARCHITECTURAL', 'Interior',    'Interior Design – Second Floor'),
  (14, 'ARCHITECTURAL', 'Interior',    'Interior Renderings'),
  (15, 'ARCHITECTURAL', 'Interior',    'Interior Details'),
  (16, 'ARCHITECTURAL', 'Detail plan', 'Wall Details'),
  (17, 'ARCHITECTURAL', 'Detail plan', 'Bathroom Details'),
  (18, 'ARCHITECTURAL', 'Detail plan', 'Walls / Partition Plan'),
  (19, 'ARCHITECTURAL', 'Detail plan', 'Sections Plan 1'),
  (20, 'ARCHITECTURAL', 'Detail plan', 'Sections Plan 2'),
  (21, 'ARCHITECTURAL', 'Detail plan', 'Floor Tiling (Porcelain) Plan'),
  (22, 'ARCHITECTURAL', 'Detail plan', 'Wall Tiling (Porcelain) Plan'),
  (23, 'ARCHITECTURAL', 'Detail plan', 'Architectural Details Plan'),
  (24, 'ARCHITECTURAL', 'Detail plan', 'Material Selection Schedule'),
  (25, 'ARCHITECTURAL', 'Detail plan', 'Reflected Ceiling Plan'),
  (26, 'ARCHITECTURAL', 'Detail plan', 'Doors & Windows Schedule'),
  (27, 'ARCHITECTURAL', 'Detail plan', 'Elevation Plan 1'),
  (28, 'ARCHITECTURAL', 'Detail plan', 'Elevation Plan 2'),
  (29, 'ELECTRICAL',    '',            'Distribution Board (Panel) Plan'),
  (30, 'ELECTRICAL',    '',            'Lighting Plan'),
  (31, 'ELECTRICAL',    '',            'Power Sockets (Outlets) Plan'),
  (32, 'ELECTRICAL',    '',            'Electrical Pipe Plan'),
  (33, 'ELECTRICAL',    '',            'Solar System'),
  (34, 'ELECTRICAL',    'FTTH',        'TV / Satellite Plan'),
  (35, 'ELECTRICAL',    'FTTH',        'CCTV Cameras Plan'),
  (36, 'ELECTRICAL',    'FTTH',        'Sound System (AV)'),
  (37, 'MECHANICAL',    '',            'Drainage Plan'),
  (38, 'MECHANICAL',    '',            'Water Supply Plan'),
  (39, 'MECHANICAL',    '',            'HVAC / Air Conditioning Plan'),
  (40, 'MECHANICAL',    '',            'Garden Irrigation & Water Fountains Plan'),
  (41, 'MECHANICAL',    '',            'Water Filtration & Pure Water Plan'),
  (42, 'STRUCTURE',     '',            'Raft Plan'),
  (43, 'STRUCTURE',     '',            'Flat Slab Plan'),
  (44, 'STRUCTURE',     '',            'Columns & Beams Plan')
) as v(n, s, sub, title)
where not exists (select 1 from public.task_presets where name = 'Villa drawing list · قائمة مخططات الفيلا');

notify pgrst, 'reload schema';


-- ===== migrations/0037_avatars.sql =====
-- 0037: a profile picture for each person (owner's call, 2026-12-14).
--
-- Pictures live in the public "avatars" bucket at avatars/<person id>/<time>.jpg (the app
-- shrinks them to 256 px first, so each is a few KB). Everyone sets their own picture; the
-- admin can set anyone's. profiles.avatar_path holds the current one.
-- Safe to run again.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects for select to authenticated, anon
  using (bucket_id = 'avatars');
drop policy if exists avatars_write on storage.objects;
create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars'
              and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Set (or clear, with null) a person's picture: yourself, or anyone for the admin.
create or replace function public.set_avatar(p_user uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or (p_user <> auth.uid() and not public.is_admin()) then
    raise exception 'Only the person or the admin can change this picture';
  end if;
  if p_path is not null and split_part(p_path, '/', 1) <> p_user::text then
    raise exception 'Only the person or the admin can change this picture';
  end if;
  update public.profiles set avatar_path = p_path where id = p_user;
end $$;
revoke all on function public.set_avatar(uuid, text) from public, anon;
grant execute on function public.set_avatar(uuid, text) to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0038_close_public_functions.sql =====
-- 0038: three helper functions were still callable without signing in (found 2026-12-14 by the
-- setup check "open_to_outsiders"). Signed-in staff keep their own grant on each.
-- Safe to run again.

revoke execute on function public.can_delete_forever()   from public, anon;
revoke execute on function public.overtime_day_ok(date)  from public, anon;
revoke execute on function public.project_task_counts()  from public, anon;

grant execute on function public.can_delete_forever()   to authenticated;
grant execute on function public.overtime_day_ok(date)  to authenticated;
grant execute on function public.project_task_counts()  to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0039_task_subject.sql =====
-- 0039: a short subject for each task (owner's call, 2026-12-14).
--
-- The title can be long; the subject is the few words shown on the "who is on what" grid
-- (e.g. "واجهة بيت ياسر"). Empty subject: the grid shows the title as before.
-- Adds one column, changes no data. Safe to run again.

alter table public.tasks add column if not exists subject text
  check (subject is null or length(trim(subject)) between 1 and 60);

notify pgrst, 'reload schema';


-- ===== migrations/0040_admin_edit_account.sql =====
-- =====================================================================
--  0040 — Admin edits anyone's name and login name  (2026-12-14)
--
--  The People page gets an "edit person" window. Name, phone, role and
--  picture were already editable; the login name (username) was not,
--  because it is also the login address <username>@cvi-tasks.local.
--  This function changes both together and keeps the saved company
--  password under the new name. Nothing is deleted. Admin only.
-- =====================================================================

create or replace function public.admin_update_account(p_user uuid, p_username text, p_full_name text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_old  text;
  v_new  text := lower(trim(coalesce(p_username, '')));
  v_name text := trim(coalesce(p_full_name, ''));
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  select username into v_old from public.profiles where id = p_user;
  if v_old is null then raise exception 'No such person'; end if;
  if v_name = '' then raise exception 'Name is required'; end if;
  if v_new !~ '^[a-z0-9._-]{2,32}$' then raise exception 'Username can only use a-z, 0-9, dot, dash (2 to 32)'; end if;

  if v_new <> v_old then
    if exists (select 1 from public.profiles where username = v_new and id <> p_user)
       or exists (select 1 from auth.users where email = v_new || '@cvi-tasks.local' and id <> p_user)
       or exists (select 1 from public.invites where username = v_new) then
      raise exception 'Username % is already taken', v_new;
    end if;
    update auth.users set email = v_new || '@cvi-tasks.local', updated_at = now() where id = p_user;
    update auth.identities
       set identity_data = identity_data || jsonb_build_object('email', v_new || '@cvi-tasks.local'), updated_at = now()
     where user_id = p_user and provider = 'email';
    update public.account_passwords set username = v_new, updated_at = now() where username = v_old;
  end if;

  update public.profiles set username = v_new, full_name = v_name where id = p_user;
end $$;

revoke execute on function public.admin_update_account(uuid, text, text) from public, anon;
grant execute on function public.admin_update_account(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0041_task_start.sql =====
-- =====================================================================
--  0041 — When a task starts  (2026-12-14)
--
--  Tasks get a start time (start_at, day + hour, Baghdad time), set when
--  the task is created and changed from the task panel, like the deadline.
--  Empty means "starts when it is given".
--
--  * start_date (an old day-only column nobody used) follows start_at, so
--    the existing detail lock (only the giver or a manager edits details)
--    covers the start time too.
--  * A start after the deadline is refused.
--  * On the start day at 08:00 the doers get "your task starts today",
--    unless the task was given that same day or is already done.
--    Friday is off, like the other reminders.
--
--  Adds only. Nothing is deleted. Safe to run again.
-- =====================================================================

alter table public.tasks add column if not exists start_at timestamptz;

-- Old day-only starts become 08:00 that day.
update public.tasks set start_at = (start_date + time '08:00') at time zone 'Asia/Baghdad'
 where start_at is null and start_date is not null;

-- Keep start_date in step, and the start before the deadline.
-- Runs early (tasks_0_… sorts before tasks_a_… and tasks_before_write).
create or replace function public.task_start_sync()
returns trigger language plpgsql as $$
begin
  new.start_date := (new.start_at at time zone 'Asia/Baghdad')::date;
  if new.start_at is not null and new.due_at is not null and new.start_at > new.due_at then
    raise exception 'START_AFTER_DEADLINE';
  end if;
  return new;
end $$;
drop trigger if exists tasks_0_start on public.tasks;
create trigger tasks_0_start before insert or update on public.tasks
  for each row execute function public.task_start_sync();

-- ---------------------------------------------------------------------
--  "Your task starts today", 08:00 Baghdad on the start day
-- ---------------------------------------------------------------------
create or replace function public.queue_start_reminders(p_at timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d date := (p_at at time zone 'Asia/Baghdad')::date;
  v_n int := 0;
  r record;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admin only'; end if;
  if extract(dow from v_d) = 5 or (p_at at time zone 'Asia/Baghdad')::time < time '08:00' then return 0; end if;

  for r in
    select distinct u.user_id, x.id as task_id
      from public.tasks x,
           lateral (select x.assignee_id as user_id
                    union select m.user_id from public.task_team m where m.task_id = x.id and m.role = 'doer') u
     where x.deleted_at is null and x.status <> 'done' and x.start_at is not null
       and (x.start_at at time zone 'Asia/Baghdad')::date = v_d
       and (x.created_at at time zone 'Asia/Baghdad')::date < v_d
       and not public.in_closed_round(x.round_id)
       and u.user_id is not null
  loop
    insert into public.reminders_sent (user_id, kind, ref) values (r.user_id, 'start_today', r.task_id::text || '@' || v_d::text)
      on conflict do nothing;
    if found then perform public.notify(r.user_id, 'start_today', r.task_id); v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

revoke execute on function public.queue_start_reminders(timestamptz) from public, anon, authenticated;

-- Every 15 minutes, next to the other reminders (only where pg_cron is on, as on Supabase).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('cvi-start', '*/15 * * * *', 'select public.queue_start_reminders(now())');
  end if;
end $$;

notify pgrst, 'reload schema';


-- ===== migrations/0042_chat_notifications.sql =====
-- =====================================================================
--  0042 — Everyone on a task hears about every chat message  (2026-12-15)
--
--  When someone writes in a task's chat, everyone on that task gets a
--  notification (a window in the open app, and a push on phone and PC):
--  the person who made it, who gave it, the doers, the people in charge,
--  the reviewer, anyone tagged, and the project lead when they are a
--  manager. Never the writer. Anyone @mentioned keeps their own
--  "mentioned" notification instead of getting two.
--
--  The red number on a task is the count of notifications of this kind
--  (chat and mentions) not yet read; opening the task reads them.
--
--  Adds only. Nothing is deleted. Safe to run again.
-- =====================================================================

-- Who is on a task (people who can open it, plus a manager who leads its project).
create or replace function public.task_audience(p_task uuid)
returns table (user_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct x.u from (
    select t.created_by as u from public.tasks t where t.id = p_task
    union select t.given_by    from public.tasks t where t.id = p_task
    union select t.assignee_id from public.tasks t where t.id = p_task
    union select t.reviewer_id from public.tasks t where t.id = p_task
    union select m.user_id from public.task_team m where m.task_id = p_task
    union select p.user_id from public.task_people p where p.task_id = p_task
    union select pr.lead_id
            from public.tasks t
            join public.projects pr on pr.id = t.project_id
            join public.profiles l on l.id = pr.lead_id and l.role::text in ('admin', 'top_manager', 'manager')
           where t.id = p_task
  ) x where x.u is not null
$$;
revoke all on function public.task_audience(uuid) from public, anon, authenticated;

-- send_message as before (0026), plus the notification to everyone on the task.
create or replace function public.send_message(p_task uuid, p_body text, p_reply_to uuid default null,
  p_mentions uuid[] default '{}', p_file_refs jsonb default '[]'::jsonb, p_images uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare c_id uuid; who uuid; body text := coalesce(p_body, ''); sender text; title text; snippet text;
begin
  if auth.uid() is null or not public.can_see_task(p_task) then raise exception 'Task not found'; end if;
  if not public.task_is_live(p_task) then raise exception 'TASK_CLOSED'; end if;
  if trim(body) = '' and coalesce(array_length(p_images, 1), 0) = 0 then raise exception 'EMPTY_MESSAGE'; end if;
  if p_reply_to is not null and not exists (select 1 from public.comments where id = p_reply_to and task_id = p_task) then
    raise exception 'Reply not found';
  end if;

  insert into public.comments (task_id, author_id, body, parent_id, file_refs)
  values (p_task, auth.uid(), body, p_reply_to,
          case when jsonb_typeof(p_file_refs) = 'array' then p_file_refs else '[]'::jsonb end)
  returning id into c_id;

  -- Only pictures the sender uploaded to this task and not yet sent.
  update public.attachments set comment_id = c_id
   where id = any(coalesce(p_images, '{}')) and task_id = p_task and uploaded_by = auth.uid() and comment_id is null;

  select full_name into sender from public.profiles where id = auth.uid();
  select t.title into title from public.tasks t where t.id = p_task;
  foreach who in array coalesce(p_mentions, '{}') loop
    if who = auth.uid() or not exists (select 1 from public.profiles where id = who and active) then continue; end if;
    if public.on_task(p_task, who) then
      insert into public.comment_mentions (comment_id, user_id, task_id) values (c_id, who, p_task) on conflict do nothing;
      perform public.notify(who, 'mentioned', p_task, coalesce(sender, '') || '|' || coalesce(title, ''));
    elsif public.is_manager_any() then
      -- A manager's mention brings the person into the task (they are told they were added).
      perform public.tag_person(p_task, who);
      insert into public.comment_mentions (comment_id, user_id, task_id) values (c_id, who, p_task) on conflict do nothing;
    end if;
    -- A member's mention of someone outside the task reaches no one: they could not open it.
  end loop;

  -- Everyone else on the task: "<sender>|<task title>|<start of the message>".
  snippet := left(regexp_replace(replace(body, '|', '/'), '\s+', ' ', 'g'), 140);
  if trim(snippet) = '' then snippet := '📷'; end if;
  for who in select a.user_id from public.task_audience(p_task) a loop
    if who = auth.uid() or who = any(coalesce(p_mentions, '{}')) then continue; end if;
    perform public.notify(who, 'chat', p_task,
      coalesce(sender, '') || '|' || coalesce(replace(title, '|', '/'), '') || '|' || snippet);
  end loop;
  return c_id;
end $$;

revoke all on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) to authenticated;

-- The red numbers: my unread chat messages and mentions, per task.
create or replace function public.unread_chat()
returns table (task_id uuid, n int)
language sql stable set search_path = public as $$
  select x.task_id, count(*)::int
    from public.notifications x
   where x.user_id = auth.uid() and x.kind in ('chat', 'mentioned') and x.read_at is null and x.task_id is not null
   group by x.task_id
$$;
revoke all on function public.unread_chat() from public, anon;
grant execute on function public.unread_chat() to authenticated;

-- Opening a task reads its chat notifications.
create or replace function public.mark_chat_read(p_task uuid)
returns void language sql set search_path = public as $$
  update public.notifications set read_at = now()
   where user_id = auth.uid() and task_id = p_task and kind in ('chat', 'mentioned') and read_at is null
$$;
revoke all on function public.mark_chat_read(uuid) from public, anon;
grant execute on function public.mark_chat_read(uuid) to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0043_parts_and_change_notices.sql =====
-- =====================================================================
--  0043 — A part for each doer, and notices when a task changes  (2026-12-16)
--
--  1. Parts: when a task has several doers, each one can be given his own
--     part ("the facade drawings", "the quantities"). It is shown in the
--     task's work window; the person is told when his part is set or changed.
--       task_team.part  +  set_task_parts(task, {"<user id>": "text", ...})
--
--  2. Change notices to the people doing the task (never to the person who
--     made the change):
--       - the deadline moved        -> kind 'due_changed'      (actor|title|new deadline)
--       - the priority changed      -> kind 'priority_changed' (actor|title|priority)
--       - someone was added to it   -> kind 'team_added'       (actor|title|new person)
--       - a part was set / changed  -> kind 'part'             (actor|title|part)
--     A person who has just had his own extension request answered is not
--     told twice. Nothing is sent for finished or deleted tasks.
--
--  Adds only. Nothing is deleted. Safe to run again.
-- =====================================================================

alter table public.task_team add column if not exists part text;

-- Who is doing a task: the doers in task_team plus the first assignee.
create or replace function public.task_doers(p_task uuid)
returns table (user_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct x.u from (
    select m.user_id as u from public.task_team m where m.task_id = p_task and m.role = 'doer'
    union select t.assignee_id from public.tasks t where t.id = p_task
  ) x where x.u is not null
$$;
revoke all on function public.task_doers(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
--  1. Parts
-- ---------------------------------------------------------------------
create or replace function public.set_task_parts(p_task uuid, p_parts jsonb, p_notify boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.tasks; r record; actor text; v text;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found or auth.uid() is null or not public.can_manage_task_row(t) then
    raise exception 'Only the task owner or a manager can edit task details';
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'object' then return; end if;
  select full_name into actor from public.profiles where id = auth.uid();

  for r in select k.key as uid, k.value as val from jsonb_each_text(p_parts) k loop
    v := nullif(trim(left(coalesce(r.val, ''), 500)), '');
    update public.task_team m set part = v
     where m.task_id = p_task and m.role = 'doer' and m.user_id::text = r.uid
       and m.part is distinct from v;
    if found and p_notify and v is not null and r.uid::uuid <> auth.uid() and t.status <> 'done' then
      perform public.notify(r.uid::uuid, 'part', p_task,
        coalesce(replace(actor, '|', '/'), '') || '|' || coalesce(replace(t.title, '|', '/'), '') || '|' || replace(v, '|', '/'));
    end if;
  end loop;
end $$;
revoke all on function public.set_task_parts(uuid, jsonb, boolean) from public, anon;
grant execute on function public.set_task_parts(uuid, jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------
--  2a. Deadline or priority changed
-- ---------------------------------------------------------------------
create or replace function public.notify_task_changes()
returns trigger language plpgsql security definer set search_path = public as $$
declare who uuid; actor text; title text;
begin
  if auth.uid() is null or new.deleted_at is not null or new.status = 'done' then return new; end if;
  if new.due_at is not distinct from old.due_at and new.priority is not distinct from old.priority then return new; end if;
  select full_name into actor from public.profiles where id = auth.uid();
  actor := coalesce(replace(actor, '|', '/'), '');
  title := coalesce(replace(new.title, '|', '/'), '');

  for who in select d.user_id from public.task_doers(new.id) d loop
    if who = auth.uid() then continue; end if;
    if new.due_at is not null and new.due_at is distinct from old.due_at
       -- the person whose extension request was just answered already has his own notice
       and not exists (select 1 from public.extension_requests e
                        where e.task_id = new.id and e.requested_by = who and e.decided_at >= now() - interval '1 minute') then
      perform public.notify(who, 'due_changed', new.id, actor || '|' || title || '|' || to_char(new.due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
    end if;
    if new.priority is distinct from old.priority then
      perform public.notify(who, 'priority_changed', new.id, actor || '|' || title || '|' || new.priority::text);
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.notify_task_changes() from public, anon, authenticated;

drop trigger if exists tasks_notify_changes on public.tasks;
create trigger tasks_notify_changes after update on public.tasks
  for each row execute function public.notify_task_changes();

-- ---------------------------------------------------------------------
--  2b. Someone added to the task: the others on it hear who joined
--      (same as 0011, plus the notice; not while a new task is being set up)
-- ---------------------------------------------------------------------
create or replace function public.notify_task_team()
returns trigger language plpgsql security definer set search_path = public as $$
declare t public.tasks; who uuid; actor text; joined text;
begin
  if new.user_id is distinct from coalesce(auth.uid(), new.added_by)
     and not exists (select 1 from public.tasks x where x.id = new.task_id and x.assignee_id = new.user_id) then
    perform public.notify(new.user_id, case new.role when 'doer' then 'assigned' else 'tagged' end, new.task_id);
  end if;
  if new.role = 'doer' then
    update public.profiles set free_since = null where id = new.user_id and free_since is not null;
  end if;

  select * into t from public.tasks where id = new.task_id;
  -- A task made a moment ago is still being set up: its team is not "joined" one by one.
  if new.role = 'doer' and auth.uid() is not null and t.deleted_at is null and t.status <> 'done'
     and t.created_at < now() - interval '2 minutes' then
    select full_name into actor from public.profiles where id = auth.uid();
    select full_name into joined from public.profiles where id = new.user_id;
    for who in select d.user_id from public.task_doers(new.task_id) d loop
      if who = auth.uid() or who = new.user_id then continue; end if;
      perform public.notify(who, 'team_added', new.task_id,
        coalesce(replace(actor, '|', '/'), '') || '|' || coalesce(replace(t.title, '|', '/'), '') || '|' || coalesce(replace(joined, '|', '/'), ''));
    end loop;
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';


-- ===== migrations/0044_namer_projects.sql =====
-- 0044: ProjectNamer (the desktop app that builds project folders on pCloud) adds each new project here too.
-- It has no login, so it calls one function with a shared token. The token is kept in app_secrets, a table
-- nobody can read through the API (RLS on, no policies). The function only ADDS a project, or fills an empty
-- folder path on one that is already there: it never renames, deletes or changes anything else.
-- The token itself is set once by hand in the SQL editor (it is not in this file):
--   insert into public.app_secrets (name, value) values ('namer_token', '<token>')
--   on conflict (name) do update set value = excluded.value;

create table if not exists public.app_secrets (
  name  text primary key,
  value text not null
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from public, anon, authenticated;

create or replace function public.namer_add_project(p_token text, p_code text, p_name text, p_type text, p_folder text)
returns text language plpgsql security definer set search_path = public as $$
declare
  want text := (select value from public.app_secrets where name = 'namer_token');
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_type public.project_type;
  v_id uuid;
begin
  if want is null or coalesce(p_token, '') = '' or p_token <> want then raise exception 'NAMER_BAD_TOKEN'; end if;
  if v_code !~ '^[0-9]{3}-[A-Z]{2,4}(-[A-Z0-9]{1,4})?$' then raise exception 'NAMER_BAD_CODE'; end if;
  if v_name = '' or length(v_name) > 200 then raise exception 'NAMER_BAD_NAME'; end if;
  v_type := case lower(coalesce(p_type, ''))
    when 'commercial' then 'commercial' when 'industrial' then 'industrial'
    when 'services' then 'services' else 'residential' end;

  select id into v_id from public.projects where code = v_code;
  if v_id is not null then
    update public.projects set folder_path = nullif(trim(p_folder), '')
     where id = v_id and coalesce(trim(folder_path), '') = '';
    return 'exists';
  end if;

  insert into public.projects (code, name, type, status, folder_path, created_by)
  values (v_code, v_name, v_type, 'active', nullif(trim(p_folder), ''), null);
  return 'added';
end $$;

revoke all on function public.namer_add_project(text, text, text, text, text) from public;
grant execute on function public.namer_add_project(text, text, text, text, text) to anon, authenticated;


-- ===== migrations/0045_late_by_time.sql =====
-- 0045: a task is late from its deadline TIME, not from the next day.
-- The summaries already worked this way; only the Projects page counts compared
-- the date, so a task due today at 4:00 PM was not late until midnight.
-- Changes one function. Touches no data. Safe to run twice.
create or replace function public.project_task_counts()
returns table (project_id uuid, total int, done int, late int, last_change timestamptz)
language sql stable security invoker set search_path = public as $$
  select t.project_id,
         count(*)::int,
         count(*) filter (where t.status = 'done')::int,
         count(*) filter (where t.status <> 'done' and t.due_at <= now())::int,
         max(t.updated_at)
    from public.tasks t
   where t.project_id is not null and t.parent_id is null and t.deleted_at is null
   group by t.project_id
$$;
revoke execute on function public.project_task_counts() from public, anon;
grant execute on function public.project_task_counts() to authenticated;


-- ===== migrations/0046_checklist_per_member.sql =====
-- =====================================================================
--  0046 — A checklist for each member, with a pCloud place per step  (2026-12-22)
--
--  checklist_items gets:
--    member_id         whose step it is (empty = for everyone on the task)
--    created_by        who wrote it
--    path, pcloud_id, pcloud_is_folder   where its file or folder is (optional)
--
--  Who may do what:
--    managers / the giver    everything, on every member's list
--    a person on the task    ticks his own steps and the shared ones, sets their
--                            place, adds steps for himself, edits and deletes
--                            the steps he wrote
--  A step whose owner has left the task counts as shared, so it can still be finished.
--
--  Adds only. Nothing is deleted. Safe to run again.
-- =====================================================================

alter table public.checklist_items
  add column if not exists member_id        uuid references public.profiles(id) on delete set null,
  add column if not exists created_by       uuid references public.profiles(id) on delete set null default auth.uid(),
  add column if not exists path             text,
  add column if not exists pcloud_id        bigint,
  add column if not exists pcloud_is_folder boolean not null default false;

create or replace function public.checklist_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.can_manage_task(old.task_id) then
    if (new.required, new.needs_proof, new.task_id, new.member_id)
       is distinct from (old.required, old.needs_proof, old.task_id, old.member_id) then
      raise exception 'Only the task owner or a manager can change checklist items';
    end if;
    if (new.text, new.position) is distinct from (old.text, old.position)
       and old.created_by is distinct from auth.uid() then
      raise exception 'Only the task owner or a manager can change checklist items';
    end if;
    -- Another member's step is his to tick, as long as he is still on the task.
    if (new.done, new.proof_path, new.path, new.pcloud_id, new.pcloud_is_folder)
       is distinct from (old.done, old.proof_path, old.path, old.pcloud_id, old.pcloud_is_folder)
       and old.member_id is not null and old.member_id <> auth.uid()
       and exists (select 1 from public.task_doers(old.task_id) d where d.user_id = old.member_id) then
      raise exception 'Only the person this step belongs to or a manager can tick it';
    end if;
  end if;
  new.created_by := old.created_by;
  if new.done and not old.done then
    new.done_by := auth.uid();
    new.done_at := now();
  elsif not new.done then
    new.done_by := null;
    new.done_at := null;
  end if;
  return new;
end $$;
revoke all on function public.checklist_before_update() from public, anon, authenticated;

drop policy if exists chk_insert on public.checklist_items;
create policy chk_insert on public.checklist_items for insert to authenticated
  with check (public.can_see_task(task_id) and public.task_is_live(task_id)
              and created_by is not distinct from auth.uid()
              and (member_id is null or member_id = auth.uid() or public.can_manage_task(task_id)));

drop policy if exists chk_delete on public.checklist_items;
create policy chk_delete on public.checklist_items for delete to authenticated
  using (public.can_manage_task(task_id) or (created_by = auth.uid() and public.can_see_task(task_id)));

notify pgrst, 'reload schema';


-- ===== migrations/0047_checklist_private.sql =====
-- =====================================================================
--  0047 — A person's checklist is private  (2026-12-22)
--
--  A step can be read by the person it belongs to and by managers (and whoever
--  gave the task). Colleagues on the same task or project no longer see it.
--  Shared steps, and steps left by someone who is no longer on the task, are
--  read by the people doing the task, so they can be finished.
--
--  The task still waits for everyone's steps before review. A member is told
--  only HOW MANY steps are left with colleagues, never what they are:
--    checklist_others_left(task)
--
--  Changes rules only. No data is touched. Safe to run again.
-- =====================================================================

create or replace function public.can_see_step(p_task uuid, p_member uuid, p_creator uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_see_task(p_task) and (
       p_member = auth.uid()
    or p_creator = auth.uid()
    or public.is_manager_any()
    or public.can_manage_task(p_task)
    or (public.is_doer(p_task)
        and (p_member is null or not exists (select 1 from public.task_doers(p_task) d where d.user_id = p_member))))
$$;
revoke all on function public.can_see_step(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_see_step(uuid, uuid, uuid) to authenticated;

drop policy if exists chk_read on public.checklist_items;
create policy chk_read on public.checklist_items for select to authenticated
  using (public.can_see_step(task_id, member_id, created_by));

drop policy if exists chk_update on public.checklist_items;
create policy chk_update on public.checklist_items for update to authenticated
  using (public.can_see_step(task_id, member_id, created_by) and public.task_is_live(task_id));

-- Unfinished steps this person cannot see. 0 for someone who may not see the task.
create or replace function public.checklist_others_left(p_task uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.checklist_items c
   where c.task_id = p_task and public.can_see_task(p_task)
     and c.required and (not c.done or (c.needs_proof and c.proof_path is null))
     and not public.can_see_step(c.task_id, c.member_id, c.created_by)
$$;
revoke all on function public.checklist_others_left(uuid) from public, anon;
grant execute on function public.checklist_others_left(uuid) to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0048_handin_notice.sql =====
-- =====================================================================
--  0048 — Handing in: tell the reviewer, and let him approve  (2026-12-23)
--
--  1. When someone doing a task sends it for review, the people in charge of
--     it get a notice (kind 'handed_in', actor|title). Before this nobody was
--     told. With nobody in charge, the person who gave the task is told.
--
--  2. The checklist and the required files are checked when the work is handed
--     in, not again at the approval. A step or a requirement added while the
--     task was waiting used to stop the manager from approving it.
--     Handing in, and finishing a task that was never handed in, are checked
--     exactly as before.
--
--  Changes rules only. No data is touched. Safe to run again.
-- =====================================================================

-- 1. ------------------------------------------------------------------
create or replace function public.notify_handed_in()
returns trigger language plpgsql security definer set search_path = public as $$
declare who uuid; actor text;
begin
  if new.status is distinct from 'in_review' or old.status is not distinct from new.status or new.deleted_at is not null then return new; end if;
  -- Only a hand-in by someone doing the work (a manager undoing an approval is not one).
  if auth.uid() is null or not public.is_doer(new.id) then return new; end if;
  select full_name into actor from public.profiles where id = auth.uid();

  for who in
    with charge as (
      select m.user_id as u from public.task_team m where m.task_id = new.id and m.role = 'owner'
      union select new.reviewer_id where new.reviewer_id is not null)
    select u from charge
    union select new.given_by where new.given_by is not null and not exists (select 1 from charge)
  loop
    if who = auth.uid() then continue; end if;
    perform public.notify(who, 'handed_in', new.id,
      coalesce(replace(actor, '|', '/'), '') || '|' || coalesce(replace(new.title, '|', '/'), ''));
  end loop;
  return new;
end $$;
revoke all on function public.notify_handed_in() from public, anon, authenticated;

drop trigger if exists tasks_notify_handed_in on public.tasks;
create trigger tasks_notify_handed_in after update of status on public.tasks
  for each row execute function public.notify_handed_in();

-- 2. ------------------------------------------------------------------
create or replace function public.task_status_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if auth.uid() is not null and not (public.can_manage_task_row(old)
       or public.is_doer(old.id) or public.is_owner(old.id)) then
    raise exception 'only the assignee can move this task';
  end if;
  if new.status in ('in_review','done') and old.status not in ('in_review','done') then
    foreach k in array old.required_deliverables loop
      if not exists (select 1 from public.task_deliverables d where d.task_id = old.id and d.kind = k) then
        raise exception 'missing: %', k;
      end if;
    end loop;
  end if;
  return new;
end $$;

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
      -- Checked once, on the way in: a step added while it waits never blocks the approval.
      if new.status in ('in_review','done') and old.status not in ('in_review','done') and exists (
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

notify pgrst, 'reload schema';


-- ===== migrations/0049_checklist_many_places.sql =====
-- =====================================================================
--  0049 — Several files on one checklist step  (2026-12-24)
--
--  A step keeps its first pCloud place where it is now (path, pcloud_id,
--  pcloud_is_folder). Any further files or folders go in the new column:
--    more_places   [{ "path": "P:\…", "pcloud_id": 12, "pcloud_is_folder": false }, …]
--
--  The same people who may set the first place may set the others.
--
--  Adds only. Nothing is deleted, no saved place changes. Safe to run again.
-- =====================================================================

alter table public.checklist_items
  add column if not exists more_places jsonb not null default '[]'::jsonb
    constraint checklist_more_places_list check (jsonb_typeof(more_places) = 'array');

create or replace function public.checklist_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.can_manage_task(old.task_id) then
    if (new.required, new.needs_proof, new.task_id, new.member_id)
       is distinct from (old.required, old.needs_proof, old.task_id, old.member_id) then
      raise exception 'Only the task owner or a manager can change checklist items';
    end if;
    if (new.text, new.position) is distinct from (old.text, old.position)
       and old.created_by is distinct from auth.uid() then
      raise exception 'Only the task owner or a manager can change checklist items';
    end if;
    -- Another member's step is his to tick, as long as he is still on the task.
    if (new.done, new.proof_path, new.path, new.pcloud_id, new.pcloud_is_folder, new.more_places)
       is distinct from (old.done, old.proof_path, old.path, old.pcloud_id, old.pcloud_is_folder, old.more_places)
       and old.member_id is not null and old.member_id <> auth.uid()
       and exists (select 1 from public.task_doers(old.task_id) d where d.user_id = old.member_id) then
      raise exception 'Only the person this step belongs to or a manager can tick it';
    end if;
  end if;
  new.created_by := old.created_by;
  if new.done and not old.done then
    new.done_by := auth.uid();
    new.done_at := now();
  elsif not new.done then
    new.done_by := null;
    new.done_at := null;
  end if;
  return new;
end $$;
revoke all on function public.checklist_before_update() from public, anon, authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0050_subtasks_are_tasks.sql =====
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


-- ===== migrations/0051_edit_extension.sql =====
-- =====================================================================
--  0051 — Edit a request for more time  (2026-12-24)
--
--  Whoever asked for more time may change the date and the reason while the
--  request still waits. The person who gave the task is told again, and the
--  task log keeps the old date and the new one. Once answered it is closed.
--
--  Adds one function. No data is touched. Safe to run again.
-- =====================================================================

create or replace function public.edit_extension(p_request uuid, p_new_due timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.extension_requests; t public.tasks; v_reason text := trim(coalesce(p_reason, ''));
begin
  -- Locked, so an answer given at the same moment is never written over.
  select * into r from public.extension_requests where id = p_request for update;
  if not found or auth.uid() is null or r.requested_by is distinct from auth.uid() then
    raise exception 'only the person who asked can edit this request';
  end if;
  if r.status <> 'pending' then raise exception 'EXTENSION_ANSWERED'; end if;
  select * into t from public.tasks where id = r.task_id and deleted_at is null;
  if not found or t.status = 'done' or not public.is_doer(r.task_id) then
    raise exception 'only the assignee can ask for more time';
  end if;
  if v_reason = '' then raise exception 'COMMENT_REQUIRED'; end if;
  if p_new_due is null or p_new_due <= now() then raise exception 'The new deadline must be in the future'; end if;
  if r.new_due_at = p_new_due and r.reason = v_reason then return; end if;

  update public.extension_requests set new_due_at = p_new_due, reason = v_reason where id = p_request;
  insert into public.activity_log (task_id, project_id, actor_id, action, old_value, new_value)
  values (r.task_id, t.project_id, auth.uid(), 'extension_edited', r.new_due_at::text, p_new_due::text);
  if t.given_by is distinct from auth.uid() then
    perform public.notify(t.given_by, 'extension_asked', r.task_id, v_reason);
  end if;
end $$;

revoke all on function public.edit_extension(uuid, timestamptz, text) from public, anon;
grant execute on function public.edit_extension(uuid, timestamptz, text) to authenticated;

notify pgrst, 'reload schema';


-- ===== migrations/0052_task_exports.sql =====
-- =====================================================================
--  0052 — Exporting a finished task for the client  (2026-12-26)
--
--  A manager exports a finished task: the handed-in files are copied to
--    <project folder>/EXP/001 - 2026-12-26 - task name
--  in pCloud, and he gets a share link for the client. One row per export.
--
--    * Only the server (the pcloud Edge Function) writes here. The app only reads.
--    * Only the manager levels see exports and their links.
--    * When a finished task is opened again, its link is marked to be stopped;
--      the server then stops it in pCloud and writes down when.
--
--  Adds only. No data is touched or deleted. Safe to run again.
-- =====================================================================

create table if not exists public.task_exports (
  id             uuid primary key default gen_random_uuid(),
  -- A task or project deleted for good leaves its export here: the link may still be open.
  task_id        uuid references public.tasks(id) on delete set null,
  project_id     uuid references public.projects(id) on delete set null,
  exp_folder_id  bigint not null,
  number         int not null check (number > 0),
  name           text not null,
  state          text not null default 'running' check (state in ('running', 'ready', 'failed')),
  error          text,
  folder_id      bigint,
  folder_path    text,
  items          int not null default 0,
  link           text,
  link_id        bigint,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  stop_wanted_at timestamptz,
  stopped_at     timestamptz,
  stopped_by     uuid references public.profiles(id) on delete set null
);
-- A number is used once per EXP folder, and a task is exported once at a time (a double tap).
create unique index if not exists task_exports_number_idx  on public.task_exports (exp_folder_id, number);
create unique index if not exists task_exports_running_idx on public.task_exports (task_id) where state = 'running';
create index if not exists task_exports_task_idx    on public.task_exports (task_id);
create index if not exists task_exports_project_idx on public.task_exports (project_id);
create index if not exists task_exports_due_idx     on public.task_exports (stop_wanted_at) where stop_wanted_at is not null and stopped_at is null;

alter table public.task_exports enable row level security;
drop policy if exists task_exports_read on public.task_exports;
create policy task_exports_read on public.task_exports for select to authenticated
  using (public.is_manager_any());
revoke all on public.task_exports from public, anon, authenticated;
grant select on public.task_exports to authenticated;
grant select, insert, update on public.task_exports to service_role;

-- A finished task opened again: what the client can open is no longer the final work.
create or replace function public.export_stop_on_reopen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'done' and new.status <> 'done' then
    update public.task_exports set stop_wanted_at = now()
     where task_id = new.id and state <> 'failed' and stopped_at is null and stop_wanted_at is null;
  end if;
  return new;
end $$;
revoke all on function public.export_stop_on_reopen() from public, anon, authenticated;

drop trigger if exists tasks_export_stop on public.tasks;
create trigger tasks_export_stop after update of status on public.tasks
  for each row execute function public.export_stop_on_reopen();

-- Open screens refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_exports') then
    execute 'alter publication ' || 'supabase_realtime add table public.task_exports';
  end if;
end $$;

notify pgrst, 'reload schema';


-- ===== migrations/0053_project_folders.sql =====
-- =====================================================================
--  0053 — New projects with their pCloud folder and tracker row (2026-12-28)
--
--  What the desktop app ProjectNamer does, from CVI Tasks: a manager makes a
--  project, and the server builds its folder in pCloud (with the standard
--  structure and templates) and adds its row to CVI_SOW_Tracker.xlsx.
--  One row here per folder made, for a project or a component inside one, so
--    * work that stopped halfway can be finished,
--    * a tracker row waits here while the file is open in Excel,
--    * two people cannot take the same project number at the same moment.
--
--  Only the server (the pcloud Edge Function) writes here. The manager levels read.
--  Adds only. No data is touched or deleted. Safe to run again.
-- =====================================================================

create table if not exists public.project_folders (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid references public.projects(id) on delete set null,
  kind               text not null check (kind in ('small', 'big', 'component')),
  number             int  not null check (number between 1 and 999),
  section            text not null,
  code               text,
  full_name          text not null check (length(trim(full_name)) between 1 and 200),
  city               text,
  folder_name        text not null,
  parent_id          bigint not null,
  parent_path        text not null,
  folder_id          bigint,
  -- What the new project in the app gets: company, lead, department.
  details            jsonb not null default '{}'::jsonb,
  state              text not null default 'running' check (state in ('running', 'ready', 'failed', 'cancelled')),
  error              text,
  busy_until         timestamptz,
  -- none: a component. gone: the project or its folder is not there any more.
  tracker_state      text not null default 'waiting' check (tracker_state in ('none', 'waiting', 'written', 'gone')),
  tracker_error      text,
  tracker_checked_at timestamptz,
  tracker_adds       int  not null default 0,
  created_by         uuid references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now()
);
-- While a folder is being made its number is taken. Afterwards the folder itself holds the number.
create unique index if not exists project_folders_number_idx on public.project_folders (number)
  where kind <> 'component' and state in ('running', 'failed');
create index if not exists project_folders_project_idx on public.project_folders (project_id);
create index if not exists project_folders_open_idx on public.project_folders (created_at)
  where state in ('running', 'failed') or tracker_state = 'waiting';

alter table public.project_folders enable row level security;
drop policy if exists project_folders_read on public.project_folders;
create policy project_folders_read on public.project_folders for select to authenticated
  using (public.is_manager_any());
revoke all on public.project_folders from public, anon, authenticated;
grant select on public.project_folders to authenticated;
grant select, insert, update on public.project_folders to service_role;

-- One writer at a time in the tracker file.
alter table public.pcloud_config add column if not exists tracker_busy_until timestamptz;

-- Open screens refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_folders') then
    execute 'alter publication ' || 'supabase_realtime add table public.project_folders';
  end if;
end $$;

notify pgrst, 'reload schema';


-- ===== migrations/0054_own_tasks_need_approval.sql =====
-- =====================================================================
--  0054 — A task an employee makes for himself needs a manager's approval  (2026-12-29)
--
--  Until now such a task had approval switched off, so handing it in moved it
--  straight to the finished ones. Even with approval on, the employee counted
--  as the giver and the reviewer of his own task, and could approve it.
--
--    * A task made by an employee always needs approval. The reviewer is the
--      manager he chose, or else the manager of his team, or else the head of
--      section. He is told at the hand-in, as for every other task.
--    * An employee cannot approve a task he made or does, switch its approval
--      off, or name himself its reviewer.
--    * Any manager level can approve it, as before.
--    * Not changed: the managers' own tasks, and tasks a manager gives
--      without approval.
--
--  Data: only OPEN tasks that employees made for themselves are updated
--  (approval on, and a manager as the reviewer). Finished tasks stay finished.
--  Nothing is deleted. Safe to run again.
-- =====================================================================

-- 1. Who reviews an employee's own task ---------------------------------
create or replace function public.default_reviewer(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select l.manager_id from public.profile_labels pl join public.labels l on l.id = pl.label_id
      where pl.profile_id = p_user and l.kind = 'team' and l.manager_id is distinct from p_user
        and public.can_be_in_charge(l.manager_id)
      order by l.position limit 1),
    (select p.id from public.profiles p
      where p.active and p.id <> p_user and p.role::text in ('top_manager', 'manager')
      order by (p.role::text = 'top_manager') desc, p.created_at limit 1))
$$;
revoke all on function public.default_reviewer(uuid) from public, anon, authenticated;

-- 2. The rules (0048, with the parts marked 0054) -----------------------
create or replace function public.task_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_col public.board_columns;
  v_manager boolean;
  v_restore boolean;
  -- 0054: an employee is signed in (not a manager level, not the server).
  v_employee boolean := auth.uid() is not null and not public.is_manager_any();
begin
  new.updated_at := now();

  -- Reviewer defaults to the creator.
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    -- 0054: what an employee makes is always approved by a manager.
    if v_employee then
      new.approval_required := true;
      if new.reviewer_id is null or not public.can_be_in_charge(new.reviewer_id) then
        new.reviewer_id := public.default_reviewer(auth.uid());
      end if;
    end if;
    if new.approval_required and new.reviewer_id is null and not v_employee then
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

  -- 0054: nor can he make it already finished.
  if tg_op = 'INSERT' and v_employee and new.status = 'done' then
    raise exception 'NEEDS_APPROVAL';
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

    -- 0054: on his own task too, an employee leaves the approval on and the reviewer a manager.
    if v_employee then
      if old.approval_required and not new.approval_required then
        raise exception 'NEEDS_APPROVAL';
      end if;
      if new.reviewer_id is distinct from old.reviewer_id
         and (new.reviewer_id is null or not public.can_be_in_charge(new.reviewer_id)) then
        new.reviewer_id := public.default_reviewer(auth.uid());
      end if;
    end if;

    if new.status is distinct from old.status then
      -- Sending for review needs the required checklist (and proofs) done.
      -- Checked once, on the way in: a step added while it waits never blocks the approval.
      if new.status in ('in_review','done') and old.status not in ('in_review','done') and exists (
           select 1 from public.checklist_items c
           where c.task_id = new.id and c.required
             and (not c.done or (c.needs_proof and c.proof_path is null))) then
        raise exception 'CHECKLIST_INCOMPLETE';
      end if;
      -- With approval on, only a manager closes the task, or someone in charge of it.
      -- 0054: never an employee who made the task or does it.
      if new.status = 'done' and old.approval_required
         and not (public.is_manager_any()
                  or (public.is_owner(old.id) and not public.is_doer(old.id)
                      and old.given_by is distinct from auth.uid())) then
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

-- 3. The open tasks employees already made for themselves ---------------
update public.tasks t
   set approval_required = true,
       reviewer_id = case when public.can_be_in_charge(t.reviewer_id) then t.reviewer_id
                          else public.default_reviewer(t.given_by) end
  from public.profiles p
 where p.id = t.given_by and p.role::text = 'member'
   and t.assignee_id = t.given_by
   and t.deleted_at is null and t.status <> 'done'
   and (not t.approval_required or not public.can_be_in_charge(t.reviewer_id));

notify pgrst, 'reload schema';


-- ===== migrations/0055_draft_form.sql =====
-- =====================================================================
--  0055 — A draft opens in the normal new-task window  (2026-12-29)
--
--  A draft kept only its title, people, deadline, project, priority and
--  company. It now also keeps the rest of the window (subject, checklist,
--  start, folder, pCloud files, each person's part), so it opens as it was
--  left and the task is created from there.
--
--  Adds one empty column. No draft is changed. The rule that only its writer
--  sees a draft (0036) covers it too. Safe to run again.
-- =====================================================================

alter table public.task_drafts add column if not exists form jsonb;

notify pgrst, 'reload schema';


-- ===== check =====
-- Expect: new_functions_found = 5, open_to_outsiders = 0.
notify pgrst, 'reload schema';
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('tag_person','queue_reminders','in_closed_round','office_summary','close_project')) as new_functions_found,
  (select count(*) from information_schema.routine_privileges
     where routine_schema = 'public' and grantee in ('anon','PUBLIC')) as open_to_outsiders;
