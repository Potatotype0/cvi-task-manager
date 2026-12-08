-- 0017: the Trash page shows who deleted each task or project.
-- deleted_by is stamped by the database at the moment deleted_at is set, and cleared on restore,
-- so nobody can fake it from the app.

alter table public.tasks    add column if not exists deleted_by uuid references public.profiles(id) on delete set null;
alter table public.projects add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

create or replace function public.stamp_deleted_by() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    new.deleted_by := auth.uid();
  elsif new.deleted_at is null then
    new.deleted_by := null;
  else
    new.deleted_by := old.deleted_by;
  end if;
  return new;
end $$;

drop trigger if exists tasks_stamp_deleted_by on public.tasks;
create trigger tasks_stamp_deleted_by before update of deleted_at, deleted_by on public.tasks
  for each row execute function public.stamp_deleted_by();

drop trigger if exists projects_stamp_deleted_by on public.projects;
create trigger projects_stamp_deleted_by before update of deleted_at, deleted_by on public.projects
  for each row execute function public.stamp_deleted_by();

revoke execute on function public.stamp_deleted_by() from public, anon, authenticated;

notify pgrst, 'reload schema';
