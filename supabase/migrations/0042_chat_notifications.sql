-- =====================================================================
--  0042 — Everyone on a task hears about every chat message  (2026-12-15)
--
--  When someone writes in a task's chat, everyone on that task gets a
--  notification (a window in the open app, and a push on phone and PC):
--  the person who made it, who gave it, the doers, the people in charge,
--  the reviewer, anyone tagged, and the project lead when they are a
--  manager. Never the writer. Anyone @mentioned keeps their own
--  "mentioned" notification instead of getting two.
--
--  The red number on a task is the count of notifications of this kind
--  (chat and mentions) not yet read; opening the task reads them.
--
--  Adds only. Nothing is deleted. Safe to run again.
-- =====================================================================

-- Who is on a task (people who can open it, plus a manager who leads its project).
create or replace function public.task_audience(p_task uuid)
returns table (user_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct x.u from (
    select t.created_by as u from public.tasks t where t.id = p_task
    union select t.given_by    from public.tasks t where t.id = p_task
    union select t.assignee_id from public.tasks t where t.id = p_task
    union select t.reviewer_id from public.tasks t where t.id = p_task
    union select m.user_id from public.task_team m where m.task_id = p_task
    union select p.user_id from public.task_people p where p.task_id = p_task
    union select pr.lead_id
            from public.tasks t
            join public.projects pr on pr.id = t.project_id
            join public.profiles l on l.id = pr.lead_id and l.role::text in ('admin', 'top_manager', 'manager')
           where t.id = p_task
  ) x where x.u is not null
$$;
revoke all on function public.task_audience(uuid) from public, anon, authenticated;

-- send_message as before (0026), plus the notification to everyone on the task.
create or replace function public.send_message(p_task uuid, p_body text, p_reply_to uuid default null,
  p_mentions uuid[] default '{}', p_file_refs jsonb default '[]'::jsonb, p_images uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare c_id uuid; who uuid; body text := coalesce(p_body, ''); sender text; title text; snippet text;
begin
  if auth.uid() is null or not public.can_see_task(p_task) then raise exception 'Task not found'; end if;
  if not public.task_is_live(p_task) then raise exception 'TASK_CLOSED'; end if;
  if trim(body) = '' and coalesce(array_length(p_images, 1), 0) = 0 then raise exception 'EMPTY_MESSAGE'; end if;
  if p_reply_to is not null and not exists (select 1 from public.comments where id = p_reply_to and task_id = p_task) then
    raise exception 'Reply not found';
  end if;

  insert into public.comments (task_id, author_id, body, parent_id, file_refs)
  values (p_task, auth.uid(), body, p_reply_to,
          case when jsonb_typeof(p_file_refs) = 'array' then p_file_refs else '[]'::jsonb end)
  returning id into c_id;

  -- Only pictures the sender uploaded to this task and not yet sent.
  update public.attachments set comment_id = c_id
   where id = any(coalesce(p_images, '{}')) and task_id = p_task and uploaded_by = auth.uid() and comment_id is null;

  select full_name into sender from public.profiles where id = auth.uid();
  select t.title into title from public.tasks t where t.id = p_task;
  foreach who in array coalesce(p_mentions, '{}') loop
    if who = auth.uid() or not exists (select 1 from public.profiles where id = who and active) then continue; end if;
    if public.on_task(p_task, who) then
      insert into public.comment_mentions (comment_id, user_id, task_id) values (c_id, who, p_task) on conflict do nothing;
      perform public.notify(who, 'mentioned', p_task, coalesce(sender, '') || '|' || coalesce(title, ''));
    elsif public.is_manager_any() then
      -- A manager's mention brings the person into the task (they are told they were added).
      perform public.tag_person(p_task, who);
      insert into public.comment_mentions (comment_id, user_id, task_id) values (c_id, who, p_task) on conflict do nothing;
    end if;
    -- A member's mention of someone outside the task reaches no one: they could not open it.
  end loop;

  -- Everyone else on the task: "<sender>|<task title>|<start of the message>".
  snippet := left(regexp_replace(replace(body, '|', '/'), '\s+', ' ', 'g'), 140);
  if trim(snippet) = '' then snippet := '📷'; end if;
  for who in select a.user_id from public.task_audience(p_task) a loop
    if who = auth.uid() or who = any(coalesce(p_mentions, '{}')) then continue; end if;
    perform public.notify(who, 'chat', p_task,
      coalesce(sender, '') || '|' || coalesce(replace(title, '|', '/'), '') || '|' || snippet);
  end loop;
  return c_id;
end $$;

revoke all on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) to authenticated;

-- The red numbers: my unread chat messages and mentions, per task.
create or replace function public.unread_chat()
returns table (task_id uuid, n int)
language sql stable set search_path = public as $$
  select x.task_id, count(*)::int
    from public.notifications x
   where x.user_id = auth.uid() and x.kind in ('chat', 'mentioned') and x.read_at is null and x.task_id is not null
   group by x.task_id
$$;
revoke all on function public.unread_chat() from public, anon;
grant execute on function public.unread_chat() to authenticated;

-- Opening a task reads its chat notifications.
create or replace function public.mark_chat_read(p_task uuid)
returns void language sql set search_path = public as $$
  update public.notifications set read_at = now()
   where user_id = auth.uid() and task_id = p_task and kind in ('chat', 'mentioned') and read_at is null
$$;
revoke all on function public.mark_chat_read(uuid) from public, anon;
grant execute on function public.mark_chat_read(uuid) to authenticated;

notify pgrst, 'reload schema';
