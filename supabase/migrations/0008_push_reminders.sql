-- =====================================================================
--  CVI Tasks v0.1 — notifications, reminders and the morning summary.
--
--  Every notification is a row in public.notifications. A Supabase
--  Database Webhook on INSERT calls the send-push Edge Function with the
--  row id, which pushes it to the person's phones and PCs.
--  pg_cron runs queue_reminders(now()) every 15 minutes (see
--  supabase/README-functions.md). Baghdad time; nothing on Friday.
-- =====================================================================

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  language   text not null default 'ar' check (language in ('ar','en')),
  created_at timestamptz not null default now()
);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  task_id    uuid references public.tasks(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  detail     text,
  url        text,
  created_at timestamptz not null default now(),
  pushed_at  timestamptz,
  read_at    timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- One reminder per person, kind and reference (task@day, or a day for summaries).
create table public.reminders_sent (
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind    text not null,
  ref     text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, ref)
);

create or replace function public.notify(p_user uuid, p_kind text, p_task uuid default null, p_detail text default null,
                                         p_project uuid default null, p_url text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, task_id, project_id, detail, url)
  select p_user, p_kind, p_task, p_project, p_detail, p_url
   where p_user is not null and exists (select 1 from public.profiles where id = p_user and active)
$$;

-- Replaces the 0006 stub (same parameters).
create or replace function public.notify_event(p_user uuid, p_title text, p_body text, p_url text)
returns void language sql security definer set search_path = public as $$
  select public.notify(p_user, p_title, null, p_body, null, p_url)
$$;

-- ---------------------------------------------------------------------
--  Event notifications
-- ---------------------------------------------------------------------
create or replace function public.notify_task_assigned()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and new.assignee_id is distinct from coalesce(auth.uid(), new.given_by)
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform public.notify(new.assignee_id, 'assigned', new.id);
  end if;
  return new;
end $$;
create trigger tasks_notify_assigned after insert or update on public.tasks
  for each row execute function public.notify_task_assigned();

create or replace function public.notify_tagged()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from new.added_by then perform public.notify(new.user_id, 'tagged', new.task_id); end if;
  return new;
end $$;
create trigger task_people_notify after insert on public.task_people
  for each row execute function public.notify_tagged();

-- "I'm free" goes to the managers of the person's teams and to the top manager(s).
create or replace function public.notify_free()
returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if new.free_since is not null and old.free_since is null then
    for v in
      select l.manager_id from public.profile_labels pl join public.labels l on l.id = pl.label_id
       where pl.profile_id = new.id and l.manager_id is not null
      union
      select id from public.profiles where role::text = 'top_manager' and active
    loop
      if v <> new.id then perform public.notify(v, 'free', null, new.full_name); end if;
    end loop;
  end if;
  return new;
end $$;
create trigger profiles_notify_free after update on public.profiles
  for each row execute function public.notify_free();

create or replace function public.notify_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.to_id, 'request', null, new.title, null, '/requests');
  elsif new.status is distinct from old.status then
    perform public.notify(new.from_id, 'request_' || new.status, new.task_id, new.title, null, '/requests');
  end if;
  return new;
end $$;
create trigger requests_notify after insert or update on public.requests
  for each row execute function public.notify_request();

create or replace function public.notify_extension()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_giver uuid;
begin
  if tg_op = 'INSERT' then
    select given_by into v_giver from public.tasks where id = new.task_id;
    perform public.notify(v_giver, 'extension_asked', new.task_id, new.reason);
  elsif new.status is distinct from old.status then
    perform public.notify(new.requested_by, 'extension_' || new.status, new.task_id);
  end if;
  return new;
end $$;
create trigger extension_notify after insert or update on public.extension_requests
  for each row execute function public.notify_extension();

create or replace function public.notify_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_assignee uuid;
begin
  select assignee_id into v_assignee from public.tasks where id = new.task_id;
  if v_assignee is distinct from new.reviewer_id then
    perform public.notify(v_assignee, case new.decision when 'approved' then 'approved' else 'returned' end, new.task_id, new.comment);
  end if;
  return new;
end $$;
create trigger reviews_notify after insert on public.reviews
  for each row execute function public.notify_review();

-- ---------------------------------------------------------------------
--  Reminders
-- ---------------------------------------------------------------------
-- Which reminders are due at p_at (without the "already sent" filter).
create or replace function public.due_reminders(p_at timestamptz)
returns table (user_id uuid, task_id uuid, kind text)
language sql stable security definer set search_path = public as $$
  with clock as (
    select (p_at at time zone 'Asia/Baghdad')::date as d,
           (p_at at time zone 'Asia/Baghdad')::time >= time '08:00' as morning
  ), t as (
    select x.id, x.assignee_id, x.given_by, x.due_at, (x.due_at at time zone 'Asia/Baghdad')::date as due_d
      from public.tasks x
     where x.deleted_at is null and x.status <> 'done' and x.assignee_id is not null and x.due_at is not null
  ), r as (
    -- Day before, at 08:00. A Saturday deadline is reminded on Thursday (Friday is off).
    select t.id, 'day_before' as kind, false as to_giver from t, clock c
     where c.morning and (t.due_d = c.d + 1 or (extract(dow from c.d) = 4 and t.due_d = c.d + 2))
    union all
    select t.id, 'hour_before', false from t where t.due_at - interval '1 hour' <= p_at and p_at < t.due_at
    union all
    -- At the deadline; one that fell on Friday is sent Saturday 08:00.
    select t.id, 'at_deadline', true from t, clock c
     where t.due_at <= p_at and (t.due_d = c.d or (t.due_d = c.d - 1 and extract(dow from t.due_d) = 5 and c.morning))
    union all
    select t.id, 'late_daily', true from t, clock c where c.morning and t.due_d < c.d
  )
  select u.user_id, r.id, r.kind
    from r join t on t.id = r.id, clock c,
         lateral (select t.assignee_id as user_id
                  union select t.given_by where r.to_giver and t.given_by is distinct from t.assignee_id) u
   where extract(dow from c.d) <> 5 and u.user_id is not null
$$;

-- Queue due reminders, the morning summary and the monthly backup note, once each.
create or replace function public.queue_reminders(p_at timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d date := (p_at at time zone 'Asia/Baghdad')::date;
  v_morning boolean := (p_at at time zone 'Asia/Baghdad')::time >= time '08:00';
  v_n int := 0;
  r record;
  v_label uuid;
  v_late int; v_today int; v_free int;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admin only'; end if;
  if extract(dow from v_d) = 5 then return 0; end if;

  for r in
    select d.user_id, d.task_id, d.kind,
           d.task_id::text || '@' || case when d.kind = 'late_daily' then v_d::text
                                          else ((t.due_at at time zone 'Asia/Baghdad')::date)::text end as ref
      from public.due_reminders(p_at) d join public.tasks t on t.id = d.task_id
  loop
    insert into public.reminders_sent (user_id, kind, ref) values (r.user_id, r.kind, r.ref) on conflict do nothing;
    if found then perform public.notify(r.user_id, r.kind, r.task_id); v_n := v_n + 1; end if;
  end loop;

  if v_morning then
    -- Morning summary: whole office for admin and top manager, their team for a lower manager.
    for r in select id, role::text as role from public.profiles where active and role::text in ('admin','top_manager','manager') loop
      insert into public.reminders_sent (user_id, kind, ref) values (r.id, 'morning', v_d::text) on conflict do nothing;
      if not found then continue; end if;
      v_label := case when r.role = 'manager' then (select id from public.labels where manager_id = r.id order by position limit 1) end;
      with scope as (
        select x.* from public.tasks x
         where x.deleted_at is null and x.status <> 'done'
           and (r.role <> 'manager'
                or exists (select 1 from public.task_labels tl where tl.task_id = x.id and tl.label_id = v_label)
                or exists (select 1 from public.profile_labels pl where pl.profile_id = x.assignee_id and pl.label_id = v_label)
                or x.given_by = r.id))
      select count(*) filter (where due_at < p_at),
             count(*) filter (where (due_at at time zone 'Asia/Baghdad')::date = v_d and due_at >= p_at)
        into v_late, v_today from scope;
      select count(*) into v_free from public.profiles p
       where p.active and p.role::text in ('manager','member')
         and (r.role <> 'manager' or exists (select 1 from public.profile_labels pl where pl.profile_id = p.id and pl.label_id = v_label))
         and (p.free_since is not null or not exists (
               select 1 from public.tasks t where t.assignee_id = p.id and t.deleted_at is null and t.status <> 'done'
                 and (t.due_at is null or t.due_at <= p_at + interval '2 days')));
      perform public.notify(r.id, 'morning', null, v_late || '|' || v_today || '|' || v_free, null, '/summary');
      v_n := v_n + 1;
    end loop;

    -- Monthly reminder to download the Excel backup (Supabase Free keeps no backups).
    if extract(day from v_d) = 1 then
      for r in select id from public.profiles where active and role::text = 'admin' loop
        insert into public.reminders_sent (user_id, kind, ref) values (r.id, 'backup', to_char(v_d, 'YYYY-MM')) on conflict do nothing;
        if found then perform public.notify(r.id, 'backup', null, null, null, '/people'); v_n := v_n + 1; end if;
      end loop;
    end if;
  end if;
  return v_n;
end $$;

-- A device belongs to whoever signed in on it last, in their language.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_language text)
returns void language sql security definer set search_path = public as $$
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, language)
  select auth.uid(), p_endpoint, p_p256dh, p_auth, case when p_language = 'en' then 'en' else 'ar' end
   where auth.uid() is not null
  on conflict (endpoint) do update
     set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, language = excluded.language
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------
--  Row Level Security
-- ---------------------------------------------------------------------
alter table public.push_subscriptions enable row level security;
alter table public.notifications      enable row level security;
alter table public.reminders_sent     enable row level security;

create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy note_read on public.notifications for select to authenticated using (user_id = auth.uid());
create policy note_mark on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, update on public.notifications to authenticated;
revoke execute on function public.queue_reminders(timestamptz) from authenticated;
revoke execute on function public.due_reminders(timestamptz) from authenticated;
