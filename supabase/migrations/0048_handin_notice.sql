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
