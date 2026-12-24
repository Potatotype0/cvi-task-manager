-- =====================================================================
--  0051 — Edit a request for more time  (2026-12-24)
--
--  Whoever asked for more time may change the date and the reason while the
--  request still waits. The person who gave the task is told again, and the
--  task log keeps the old date and the new one. Once answered it is closed.
--
--  Adds one function. No data is touched. Safe to run again.
-- =====================================================================

create or replace function public.edit_extension(p_request uuid, p_new_due timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.extension_requests; t public.tasks; v_reason text := trim(coalesce(p_reason, ''));
begin
  -- Locked, so an answer given at the same moment is never written over.
  select * into r from public.extension_requests where id = p_request for update;
  if not found or auth.uid() is null or r.requested_by is distinct from auth.uid() then
    raise exception 'only the person who asked can edit this request';
  end if;
  if r.status <> 'pending' then raise exception 'EXTENSION_ANSWERED'; end if;
  select * into t from public.tasks where id = r.task_id and deleted_at is null;
  if not found or t.status = 'done' or not public.is_doer(r.task_id) then
    raise exception 'only the assignee can ask for more time';
  end if;
  if v_reason = '' then raise exception 'COMMENT_REQUIRED'; end if;
  if p_new_due is null or p_new_due <= now() then raise exception 'The new deadline must be in the future'; end if;
  if r.new_due_at = p_new_due and r.reason = v_reason then return; end if;

  update public.extension_requests set new_due_at = p_new_due, reason = v_reason where id = p_request;
  insert into public.activity_log (task_id, project_id, actor_id, action, old_value, new_value)
  values (r.task_id, t.project_id, auth.uid(), 'extension_edited', r.new_due_at::text, p_new_due::text);
  if t.given_by is distinct from auth.uid() then
    perform public.notify(t.given_by, 'extension_asked', r.task_id, v_reason);
  end if;
end $$;

revoke all on function public.edit_extension(uuid, timestamptz, text) from public, anon;
grant execute on function public.edit_extension(uuid, timestamptz, text) to authenticated;

notify pgrst, 'reload schema';
