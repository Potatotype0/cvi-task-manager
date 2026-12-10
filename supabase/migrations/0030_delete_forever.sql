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
