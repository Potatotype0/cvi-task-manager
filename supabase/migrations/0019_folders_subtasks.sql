-- 0019: pCloud folder on projects and tasks, and sub-tasks visible to the people doing the parent task.
--
--   * projects.folder_path: where the project lives in pCloud (e.g. P:\Meow City). Set once on the project.
--   * tasks.folder_path: where THIS task's files are (a folder path, or a pCloud share link). New tasks start
--     from the project's folder. Only the giver or a manager changes it, like the other task details.
--   * Sub-tasks: until now a sub-task was visible only to the people named on it, so the employee doing the
--     parent task often could not see the sub-tasks the manager added. Anyone who can see the parent through
--     being on it (creator, giver, doer, owner, tagged) now sees its sub-tasks too.

alter table public.projects add column if not exists folder_path text
  check (folder_path is null or length(folder_path) <= 500);
alter table public.tasks add column if not exists folder_path text
  check (folder_path is null or length(folder_path) <= 500);

-- Same as 0011, with the folder added to the details only a manager or the giver may change.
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
    if (new.assignee_id, new.given_by, new.required_deliverables, new.required_file_types, new.folder_path)
       is distinct from (old.assignee_id, old.given_by, old.required_deliverables, old.required_file_types, old.folder_path) then
      raise exception 'Only the task owner or a manager can edit task details';
    end if;
  end if;
  return new;
end $$;

-- Same as 0011, plus: you also see the sub-tasks of a task you are on.
create or replace function public.can_see_task_row(t public.tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and (
       public.is_top()
    or t.created_by  = auth.uid()
    or t.given_by    = auth.uid()
    or t.assignee_id = auth.uid()
    or t.reviewer_id = auth.uid()
    or exists (select 1 from public.task_people p where p.task_id = t.id and p.user_id = auth.uid())
    or exists (select 1 from public.task_team m where m.task_id = t.id and m.user_id = auth.uid())
    or (t.parent_id is not null and exists (
         select 1 from public.tasks pt
          where pt.id = t.parent_id and pt.deleted_at is null
            and (pt.created_by = auth.uid() or pt.given_by = auth.uid() or pt.assignee_id = auth.uid()
                 or pt.reviewer_id = auth.uid()
                 or exists (select 1 from public.task_people p where p.task_id = pt.id and p.user_id = auth.uid())
                 or exists (select 1 from public.task_team m where m.task_id = pt.id and m.user_id = auth.uid())))))
$$;

notify pgrst, 'reload schema';
