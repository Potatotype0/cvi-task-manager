# Notifications setup (Supabase, free plan)

Do these once, after running every file in `supabase/migrations/` in order.

## 1. The send-push function

1. Supabase dashboard → **Edge Functions** → **Deploy a new function** → name it `send-push`.
2. Paste `supabase/functions/send-push/index.ts`. Deploy.
3. Open the function's settings and turn **Verify JWT** **off**. The function only sends notifications that are already queued, once each, so it needs no login.
4. **Edge Functions → Secrets**: add `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` from the gitignored `.secrets/` folder. Never commit them.

Check: open `https://<project>.supabase.co/functions/v1/send-push` with POST and an empty body. It should answer **400 missing id**.

## 2 and 3. Push each notification, run reminders (one SQL paste)

Supabase moved the Webhooks screen, so this does the same job in SQL. In the SQL editor, paste and Run, with `<project>` replaced by the project's id (the part before `.supabase.co`):

```sql
create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function public.push_new_notification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://<project>.supabase.co/functions/v1/send-push',
    body := jsonb_build_object('notification_id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
end $$;
revoke execute on function public.push_new_notification() from public, anon, authenticated;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.push_new_notification();

select cron.schedule('cvi-reminders', '*/15 * * * *', $$ select public.queue_reminders(now()) $$);
select cron.schedule('cvi-trash',     '30 0 * * *',   $$ select public.purge_trash() $$);
```

The result is a job id number.

`queue_reminders` handles the rules by itself:

- Baghdad time.
- Nothing on Friday.
- The morning summary after 08:00.
- The day-before, one-hour, at-deadline and daily-late reminders.
- The monthly backup note on the 1st.
- Everything is sent once, whatever the timing of the cron.

To stop the reminders: `select cron.unschedule('cvi-reminders');`

Done on staging (zpnkrhhhdwtjcoqknkzx) 2026-11-28: send-push answers 400 / "nothing to send", JWT off, secrets set, trigger and cron (job 2) in place.
