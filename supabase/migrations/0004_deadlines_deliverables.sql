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
