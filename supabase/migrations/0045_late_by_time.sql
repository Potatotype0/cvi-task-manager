-- 0045: a task is late from its deadline TIME, not from the next day.
-- The summaries already worked this way; only the Projects page counts compared
-- the date, so a task due today at 4:00 PM was not late until midnight.
-- Changes one function. Touches no data. Safe to run twice.
create or replace function public.project_task_counts()
returns table (project_id uuid, total int, done int, late int, last_change timestamptz)
language sql stable security invoker set search_path = public as $$
  select t.project_id,
         count(*)::int,
         count(*) filter (where t.status = 'done')::int,
         count(*) filter (where t.status <> 'done' and t.due_at <= now())::int,
         max(t.updated_at)
    from public.tasks t
   where t.project_id is not null and t.parent_id is null and t.deleted_at is null
   group by t.project_id
$$;
revoke execute on function public.project_task_counts() from public, anon;
grant execute on function public.project_task_counts() to authenticated;
