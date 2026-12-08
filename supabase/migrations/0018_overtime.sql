-- 0018: overtime. Someone doing a task can say "I worked overtime on this today" (owner's ask, 2026-12-08).
--
--   * one row per person, task and day: the hours (0.5 to 12) and an optional note
--   * only a doer of the task can log it, only for themself, and only for the last 7 days
--     (so "yesterday" works when they log it the next morning), never a future day
--   * everyone who can see the task sees its overtime (managers see every task since 0016)

create table if not exists public.task_overtime (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  day        date not null default (now() at time zone 'Asia/Baghdad')::date,
  hours      numeric(3,1) not null check (hours >= 0.5 and hours <= 12),
  note       text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (task_id, user_id, day)
);
create index if not exists task_overtime_user_day_idx on public.task_overtime (user_id, day);

create or replace function public.overtime_day_ok(p_day date) returns boolean
language sql stable set search_path = public as $$
  select p_day <= (now() at time zone 'Asia/Baghdad')::date
     and p_day >= (now() at time zone 'Asia/Baghdad')::date - 7
$$;
grant execute on function public.overtime_day_ok(date) to authenticated;

alter table public.task_overtime enable row level security;

drop policy if exists overtime_read on public.task_overtime;
create policy overtime_read on public.task_overtime for select to authenticated
  using (user_id = auth.uid() or public.can_see_task(task_id));

drop policy if exists overtime_add on public.task_overtime;
create policy overtime_add on public.task_overtime for insert to authenticated
  with check (user_id = auth.uid() and public.is_doer(task_id) and public.overtime_day_ok(day));

drop policy if exists overtime_change on public.task_overtime;
create policy overtime_change on public.task_overtime for update to authenticated
  using (user_id = auth.uid() and public.overtime_day_ok(day))
  with check (user_id = auth.uid() and public.is_doer(task_id) and public.overtime_day_ok(day));

drop policy if exists overtime_remove on public.task_overtime;
create policy overtime_remove on public.task_overtime for delete to authenticated
  using (user_id = auth.uid() and public.overtime_day_ok(day));

grant select, insert, update, delete on public.task_overtime to authenticated;

-- Open task windows refresh by themselves (does nothing without Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_overtime') then
    execute 'alter publication ' || 'supabase_realtime add table public.task_overtime';
  end if;
end $$;

notify pgrst, 'reload schema';
