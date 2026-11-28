-- =====================================================================
--  CVI Tasks v0.1 — free people and requests
--
--  Free = no open task due within the next 2 days (a late open task
--  counts as work), or the person tapped "I'm free". Managers see the list.
--  A request ("I need site photos") turns into a task when accepted.
-- =====================================================================

alter table public.profiles add column free_since timestamptz;

create or replace function public.mark_me_free()
returns void language sql security definer set search_path = public as $$
  update public.profiles set free_since = coalesce(free_since, now()) where id = auth.uid() and active
$$;

-- Getting a task ends "I'm free".
create or replace function public.task_clears_free()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    update public.profiles set free_since = null where id = new.assignee_id and free_since is not null;
  end if;
  return new;
end $$;
create trigger tasks_clear_free after insert or update on public.tasks
  for each row execute function public.task_clears_free();

create or replace function public.free_people(p_at timestamptz default now())
returns table (profile_id uuid, reason text)
language sql stable security definer set search_path = public as $$
  select p.id, case when p.free_since is not null then 'asked' else 'no_tasks' end
    from public.profiles p
   where public.is_manager_any()
     and p.active and p.role::text in ('manager','member')
     and (p.free_since is not null or not exists (
           select 1 from public.tasks t
            where t.assignee_id = p.id and t.deleted_at is null and t.status <> 'done'
              and (t.due_at is null or t.due_at <= p_at + interval '2 days')))
   order by p.full_name
$$;

-- ---------------------------------------------------------------------
--  Requests
-- ---------------------------------------------------------------------
create table public.requests (
  id              uuid primary key default gen_random_uuid(),
  from_id         uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  to_id           uuid not null references public.profiles(id) on delete cascade,
  title           text not null check (length(trim(title)) > 0),
  note            text,
  link            text,
  attachment_path text,              -- storage: request-files/<request id>/<file>
  needed_by       timestamptz not null,
  status          text not null default 'open' check (status in ('open','accepted','declined')),
  reply           text,
  task_id         uuid references public.tasks(id) on delete set null,
  created_at      timestamptz not null default now(),
  answered_at     timestamptz,
  check (from_id <> to_id)
);
create index requests_to_idx on public.requests (to_id) where status = 'open';

create or replace function public.accept_request(p_request uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.requests; v_task uuid;
begin
  select * into r from public.requests where id = p_request and status = 'open';
  if not found or r.to_id <> auth.uid() then raise exception 'only the receiver can answer this request'; end if;
  insert into public.tasks (title, created_by, assignee_id, due_at, approval_required)
  values (r.title, r.from_id, r.to_id, r.needed_by, false)
  returning id into v_task;
  if coalesce(trim(r.note), '') <> '' or coalesce(trim(r.link), '') <> '' then
    insert into public.comments (task_id, author_id, body)
    values (v_task, r.from_id, concat_ws(E'\n', nullif(trim(r.note), ''), nullif(trim(r.link), '')));
  end if;
  update public.requests set status = 'accepted', task_id = v_task, answered_at = now() where id = p_request;
  return v_task;
end $$;

create or replace function public.decline_request(p_request uuid, p_reply text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_reply), '') = '' then raise exception 'COMMENT_REQUIRED'; end if;
  update public.requests set status = 'declined', reply = p_reply, answered_at = now()
   where id = p_request and status = 'open' and to_id = auth.uid();
  if not found then raise exception 'only the receiver can answer this request'; end if;
end $$;

alter table public.requests enable row level security;
create policy req_read on public.requests for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid() or public.is_top());
create policy req_insert on public.requests for insert to authenticated
  with check (from_id = auth.uid() and status = 'open' and task_id is null);
-- Only the sender may edit an open request; answers go through accept/decline.
create policy req_update on public.requests for update to authenticated
  using (from_id = auth.uid() and status = 'open') with check (from_id = auth.uid() and status = 'open' and task_id is null);
create policy req_delete on public.requests for delete to authenticated
  using (from_id = auth.uid() and status = 'open');

-- Files on requests: request-files/<request id>/<file name>
insert into storage.buckets (id, name, public) values ('request-files', 'request-files', false)
on conflict (id) do nothing;
create policy request_files_read on storage.objects for select to authenticated
  using (bucket_id = 'request-files' and exists (
    select 1 from public.requests r where r.id::text = (storage.foldername(name))[1]
      and (r.from_id = auth.uid() or r.to_id = auth.uid() or public.is_top())));
create policy request_files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'request-files' and exists (
    select 1 from public.requests r where r.id::text = (storage.foldername(name))[1] and r.from_id = auth.uid()));

grant select, insert, update, delete on public.requests to authenticated;
grant execute on all functions in schema public to authenticated;
