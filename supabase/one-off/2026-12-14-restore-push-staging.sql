-- =====================================================================
--  One-off (2026-12-14), cviarch-staging only: turn push notifications back on.
--
--  The 2026-12-14 wipe removed the hook that sends every new notification to
--  the send-push function (it lived in the public schema), so since then no
--  phone or computer got a notification. This puts it back, exactly as in
--  supabase/README-functions.md, with the staging project id filled in.
--  It deletes nothing and is safe to run twice.
-- =====================================================================
create extension if not exists pg_net;

create or replace function public.push_new_notification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://zpnkrhhhdwtjcoqknkzx.supabase.co/functions/v1/send-push',
    body := jsonb_build_object('notification_id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
end $$;
revoke execute on function public.push_new_notification() from public, anon, authenticated;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.push_new_notification();

-- Check: hook_in_place = 1, and the reminder jobs (kept by the wipe) are listed.
select
  (select count(*) from pg_trigger where tgname = 'notifications_push') as hook_in_place,
  (select string_agg(jobname, ', ') from cron.job) as reminder_jobs;
