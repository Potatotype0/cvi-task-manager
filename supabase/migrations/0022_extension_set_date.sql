-- 0022: answering "more time" with the manager's own date (owner's call 2026-12-09).
-- Besides approve / decline, whoever can manage the task may set a different deadline. The request
-- is closed as 'changed', the task's deadline becomes that date, and the person who asked is told.

alter table public.extension_requests add column if not exists set_due_at timestamptz;
alter table public.extension_requests drop constraint if exists extension_requests_status_check;
alter table public.extension_requests add constraint extension_requests_status_check
  check (status in ('pending', 'approved', 'declined', 'changed'));

create or replace function public.set_extension_date(p_request uuid, p_due timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare r public.extension_requests; t public.tasks;
begin
  select * into r from public.extension_requests where id = p_request and status = 'pending';
  if not found then raise exception 'Request not found'; end if;
  select * into t from public.tasks where id = r.task_id;
  if not public.can_manage_task_row(t) then
    raise exception 'only the person who gave the task can decide';
  end if;
  if p_due is null or p_due <= now() then raise exception 'The new deadline must be in the future'; end if;
  update public.extension_requests
     set status = 'changed', set_due_at = p_due, decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  update public.tasks set due_at = p_due where id = r.task_id;
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (r.task_id, t.project_id, auth.uid(), 'extension_changed', p_due::text);
end $$;

revoke all on function public.set_extension_date(uuid, timestamptz) from public, anon;
grant execute on function public.set_extension_date(uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';
