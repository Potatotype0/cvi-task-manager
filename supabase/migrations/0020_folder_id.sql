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
