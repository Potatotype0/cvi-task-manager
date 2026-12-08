-- 0016: lower managers (Adel, Reda) get the same reach as the top manager (owner's call, 2026-12-08).
--
--   * see every task and every project
--   * edit any task's details, approve or send back any task
--   * give tasks to anyone (the top manager and admin included)
--   * run any project (phases, columns, close, pause)
--
-- All of these rules read public.is_top(), so widening it to include 'manager' is the whole change.
-- Not changed: the People page and passwords stay admin-only (is_admin), the weekly report and the
-- morning / Thursday notifications keep their own role lists, and "I have no work" still goes to
-- the team manager and the top manager.

create or replace function public.is_top() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role()::text in ('admin','top_manager','manager'), false)
$$;

grant execute on function public.is_top() to authenticated;

notify pgrst, 'reload schema';
