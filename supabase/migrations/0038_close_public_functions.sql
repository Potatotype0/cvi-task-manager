-- 0038: three helper functions were still callable without signing in (found 2026-12-14 by the
-- setup check "open_to_outsiders"). Signed-in staff keep their own grant on each.
-- Safe to run again.

revoke execute on function public.can_delete_forever()   from public, anon;
revoke execute on function public.overtime_day_ok(date)  from public, anon;
revoke execute on function public.project_task_counts()  from public, anon;

grant execute on function public.can_delete_forever()   to authenticated;
grant execute on function public.overtime_day_ok(date)  to authenticated;
grant execute on function public.project_task_counts()  to authenticated;

notify pgrst, 'reload schema';
