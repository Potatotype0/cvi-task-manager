-- 0026: Chat in every task (replaces the comment thread). The comments table carries the messages:
--   * a reply points at the message it answers (parent_id, now any message, shown as a quote)
--   * #file tags: the task files a message names (file_refs), so the chip opens the right file
--   * pictures sent in the chat are task files tied to the message (attachments.comment_id)
--   * a message may be only a picture, so the body may be empty
--   * whoever is @mentioned gets a notification

alter table public.comments drop constraint if exists comments_body_check;
alter table public.comments add constraint comments_body_check check (length(body) <= 8000);
alter table public.comments add column if not exists file_refs jsonb not null default '[]'::jsonb;
alter table public.comments drop constraint if exists comments_file_refs_check;
alter table public.comments add constraint comments_file_refs_check check (jsonb_typeof(file_refs) = 'array');

-- Is this person part of the task (or someone who sees every task)?
create or replace function public.on_task(p_task uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.active and p.role::text in ('admin', 'top_manager'))
      or exists (select 1 from public.tasks t where t.id = p_task
                   and p_user in (t.created_by, t.given_by, t.assignee_id, t.reviewer_id))
      or exists (select 1 from public.task_team m where m.task_id = p_task and m.user_id = p_user)
      or exists (select 1 from public.task_people p where p.task_id = p_task and p.user_id = p_user)
$$;
revoke all on function public.on_task(uuid, uuid) from public, anon;
grant execute on function public.on_task(uuid, uuid) to authenticated;

-- Send one message: text, the message it replies to, mentions, file tags and pictures already uploaded
-- to the task by the sender. Returns the new message's id.
-- p_file_refs: [{ "kind": "attachment"|"pcloud", "id": "<uuid or pCloud file id>", "name": "…", "path": "P:\\…" }, …]
create or replace function public.send_message(p_task uuid, p_body text, p_reply_to uuid default null,
  p_mentions uuid[] default '{}', p_file_refs jsonb default '[]'::jsonb, p_images uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare c_id uuid; who uuid; body text := coalesce(p_body, ''); sender text; title text;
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
  return c_id;
end $$;

revoke all on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, uuid[], jsonb, uuid[]) to authenticated;

-- Pictures and reactions arrive live too.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['attachments', 'comment_reactions'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute 'alter publication ' || 'supabase_realtime add table public.' || quote_ident(t);
    end if;
  end loop;
end $$;
