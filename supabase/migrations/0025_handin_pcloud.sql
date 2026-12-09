-- 0025: Hand-in through pCloud. When sending a task for review, the doer points at where the finished
-- work is (a pCloud folder and / or files, picked in the app) and may add a note for the reviewer.
-- The pCloud places are kept as deliverables of kind 'file' (so they count as "a file was handed in").

alter table public.task_deliverables
  add column if not exists pcloud_id        bigint,
  add column if not exists pcloud_is_folder boolean not null default false,
  add column if not exists path             text,
  add column if not exists name             text,
  add column if not exists ext              text,
  add column if not exists size             bigint;

alter table public.task_deliverables drop constraint if exists task_deliverables_check;
alter table public.task_deliverables add constraint task_deliverables_check
  check ((kind = 'link'   and coalesce(trim(link), '')   <> '')
      or (kind = 'answer' and coalesce(trim(answer), '') <> '')
      or (kind = 'file'   and (attachment_id is not null or coalesce(trim(link), '') <> '' or pcloud_id is not null)));

-- The latest hand-in note, for the reviewer (the history keeps every one as a comment).
alter table public.tasks
  add column if not exists handin_note  text,
  add column if not exists handed_in_at timestamptz;

-- Hand in: save the pCloud places and the note, then send for review (or finish, when no review is needed).
-- p_items: [{ "id": 123, "folder": true|false, "path": "P:\\…", "name": "…", "ext": "rvt", "size": 0 }, …]
create or replace function public.hand_in(p_task uuid, p_note text, p_items jsonb default '[]'::jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare t public.tasks; it jsonb; next_status public.task_status; note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into t from public.tasks where id = p_task and deleted_at is null;
  if not found then raise exception 'Task not found'; end if;
  if auth.uid() is null or not (public.is_doer(p_task) or public.can_manage_task_row(t)) then
    raise exception 'only the assignee can hand in';
  end if;
  if t.status in ('in_review', 'done') then raise exception 'ALREADY_HANDED_IN'; end if;

  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if (it->>'id') is null or coalesce(trim(it->>'path'), '') = '' then continue; end if;
    -- The same place handed in again is kept once.
    if exists (select 1 from public.task_deliverables d where d.task_id = p_task and d.pcloud_id = (it->>'id')::bigint
               and d.pcloud_is_folder = coalesce((it->>'folder')::boolean, false)) then continue; end if;
    insert into public.task_deliverables (task_id, kind, pcloud_id, pcloud_is_folder, path, name, ext, size, created_by)
    values (p_task, 'file', (it->>'id')::bigint, coalesce((it->>'folder')::boolean, false), it->>'path',
            nullif(it->>'name', ''), nullif(lower(it->>'ext'), ''), nullif(it->>'size', '')::bigint, auth.uid());
  end loop;

  update public.tasks set handin_note = note, handed_in_at = now() where id = p_task;
  if note is not null then
    insert into public.comments (task_id, author_id, body) values (p_task, auth.uid(), note);
  end if;

  next_status := case when t.approval_required then 'in_review'::public.task_status else 'done'::public.task_status end;
  update public.tasks set status = next_status where id = p_task;   -- the status rules check what is still missing
  return next_status::text;
end $$;

revoke all on function public.hand_in(uuid, text, jsonb) from public, anon;
grant execute on function public.hand_in(uuid, text, jsonb) to authenticated;
