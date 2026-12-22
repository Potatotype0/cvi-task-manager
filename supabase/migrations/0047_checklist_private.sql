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
