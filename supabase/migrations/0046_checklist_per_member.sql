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
