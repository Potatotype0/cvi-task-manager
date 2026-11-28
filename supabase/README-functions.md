# Notifications setup (Supabase, free plan)

Do these once, after running every file in `supabase/migrations/` in order.

## 1. The send-push function

1. Supabase dashboard → **Edge Functions** → **Deploy a new function** → name it `send-push`.
2. Paste `supabase/functions/send-push/index.ts`. Deploy.
3. Open the function's settings and turn **Verify JWT** **off**. The function only sends notifications that are already queued, once each, so it needs no login.
4. **Edge Functions → Secrets**: add `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` from the gitignored `.secrets/` folder. Never commit them.

Check: open `https://<project>.supabase.co/functions/v1/send-push` with POST and an empty body. It should answer **400 missing id**.

## 2. Push each new notification

**Database → Webhooks → Create a new hook**

- Name: `push-notifications`
- Table: `public.notifications`, event **Insert**
- Type: **Supabase Edge Functions**, function `send-push`, method POST

## 3. Reminders every 15 minutes, trash once a day

**Database → Extensions**: enable `pg_cron`. Then run this in the SQL editor:

```sql
select cron.schedule('cvi-reminders', '*/15 * * * *', $$ select public.queue_reminders(now()) $$);
select cron.schedule('cvi-trash',     '30 0 * * *',   $$ select public.purge_trash() $$);
```

`queue_reminders` handles the rules by itself:

- Baghdad time.
- Nothing on Friday.
- The morning summary after 08:00.
- The day-before, one-hour, at-deadline and daily-late reminders.
- The monthly backup note on the 1st.
- Everything is sent once, whatever the timing of the cron.

To stop: `select cron.unschedule('cvi-reminders');`
