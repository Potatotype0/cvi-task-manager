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
