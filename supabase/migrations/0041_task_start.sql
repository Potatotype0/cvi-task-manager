-- =====================================================================
--  0041 — When a task starts  (2026-12-14)
--
--  Tasks get a start time (start_at, day + hour, Baghdad time), set when
--  the task is created and changed from the task panel, like the deadline.
--  Empty means "starts when it is given".
--
--  * start_date (an old day-only column nobody used) follows start_at, so
--    the existing detail lock (only the giver or a manager edits details)
--    covers the start time too.
--  * A start after the deadline is refused.
--  * On the start day at 08:00 the doers get "your task starts today",
--    unless the task was given that same day or is already done.
--    Friday is off, like the other reminders.
--
--  Adds only. Nothing is deleted. Safe to run again.
-- =====================================================================

alter table public.tasks add column if not exists start_at timestamptz;

-- Old day-only starts become 08:00 that day.
update public.tasks set start_at = (start_date + time '08:00') at time zone 'Asia/Baghdad'
 where start_at is null and start_date is not null;

-- Keep start_date in step, and the start before the deadline.
-- Runs early (tasks_0_… sorts before tasks_a_… and tasks_before_write).
create or replace function public.task_start_sync()
returns trigger language plpgsql as $$
begin
  new.start_date := (new.start_at at time zone 'Asia/Baghdad')::date;
  if new.start_at is not null and new.due_at is not null and new.start_at > new.due_at then
    raise exception 'START_AFTER_DEADLINE';
  end if;
  return new;
end $$;
drop trigger if exists tasks_0_start on public.tasks;
create trigger tasks_0_start before insert or update on public.tasks
  for each row execute function public.task_start_sync();

-- ---------------------------------------------------------------------
--  "Your task starts today", 08:00 Baghdad on the start day
-- ---------------------------------------------------------------------
create or replace function public.queue_start_reminders(p_at timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d date := (p_at at time zone 'Asia/Baghdad')::date;
  v_n int := 0;
  r record;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admin only'; end if;
  if extract(dow from v_d) = 5 or (p_at at time zone 'Asia/Baghdad')::time < time '08:00' then return 0; end if;

  for r in
    select distinct u.user_id, x.id as task_id
      from public.tasks x,
           lateral (select x.assignee_id as user_id
                    union select m.user_id from public.task_team m where m.task_id = x.id and m.role = 'doer') u
     where x.deleted_at is null and x.status <> 'done' and x.start_at is not null
       and (x.start_at at time zone 'Asia/Baghdad')::date = v_d
       and (x.created_at at time zone 'Asia/Baghdad')::date < v_d
       and not public.in_closed_round(x.round_id)
       and u.user_id is not null
  loop
    insert into public.reminders_sent (user_id, kind, ref) values (r.user_id, 'start_today', r.task_id::text || '@' || v_d::text)
      on conflict do nothing;
    if found then perform public.notify(r.user_id, 'start_today', r.task_id); v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

revoke execute on function public.queue_start_reminders(timestamptz) from public, anon, authenticated;

-- Every 15 minutes, next to the other reminders (only where pg_cron is on, as on Supabase).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('cvi-start', '*/15 * * * *', 'select public.queue_start_reminders(now())');
  end if;
end $$;

notify pgrst, 'reload schema';
