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
