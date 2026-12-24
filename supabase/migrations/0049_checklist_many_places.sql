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
