-- 0024: "Send back for edits" can carry pictures: the reviewer marks up an image (circles, arrows, text)
-- and it goes back with the note. The pictures are ordinary task files (attachments) tied to the review
-- and to the comment the review writes, so the doer sees them under the note.

alter table public.attachments add column if not exists review_id uuid references public.reviews(id) on delete set null;
create index if not exists attachments_review_idx on public.attachments (review_id) where review_id is not null;

-- The same review as review_task(p_task, p_decision, p_comment), plus the reviewer's own uploaded pictures.
create or replace function public.review_task(p_task uuid, p_decision public.review_decision, p_comment text, p_images uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.tasks; r_id uuid; c_id uuid;
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found then raise exception 'Task not found'; end if;
  if auth.uid() is null or not (public.is_owner(p_task) or public.can_manage_task_row(t)) then
    raise exception 'Only the reviewer or a manager can review this task';
  end if;
  if p_decision = 'changes_requested' and coalesce(trim(p_comment), '') = '' then
    raise exception 'COMMENT_REQUIRED';
  end if;
  insert into public.reviews (task_id, reviewer_id, decision, comment)
  values (p_task, auth.uid(), p_decision, p_comment) returning id into r_id;
  if coalesce(trim(p_comment), '') <> '' then
    insert into public.comments (task_id, author_id, body) values (p_task, auth.uid(), p_comment) returning id into c_id;
  end if;
  -- Only pictures this reviewer uploaded to this task.
  update public.attachments set review_id = r_id, comment_id = coalesce(c_id, comment_id)
   where id = any(coalesce(p_images, '{}'::uuid[])) and task_id = p_task and uploaded_by = auth.uid();
  insert into public.activity_log (task_id, project_id, actor_id, action, new_value)
  values (p_task, t.project_id, auth.uid(), 'reviewed', p_decision::text);
  update public.tasks
     set status = case p_decision when 'approved' then 'done'::public.task_status
                                  else 'in_progress'::public.task_status end
   where id = p_task;
  return r_id;
end $$;

revoke all on function public.review_task(uuid, public.review_decision, text, uuid[]) from public, anon;
grant execute on function public.review_task(uuid, public.review_decision, text, uuid[]) to authenticated;
