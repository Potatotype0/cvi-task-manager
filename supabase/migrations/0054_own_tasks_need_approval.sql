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
