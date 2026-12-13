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

## 4. WhatsApp when a task is given or someone is added

`send-push` also sends a WhatsApp message for these two events, from the company's own WhatsApp Business number, through Meta's official WhatsApp Cloud API. It needs no agent and no other server. Until the secrets below are set, it does nothing, and the app works as before.

The person gets it only if the People page has their phone number. Iraqi numbers work as `0770…`, `+964 770…` or `00964…`.

### A. One time at Meta (about 30 minutes, plus approval)

1. Get a SIM number for the company that is **not** on WhatsApp or WhatsApp Business already. If it is, delete that WhatsApp account first. It only needs to receive one SMS or call for the code.
2. Go to <https://business.facebook.com>, create the business account (CVI Arch), and verify it when Meta asks.
3. Go to <https://developers.facebook.com> → **My Apps** → **Create app** → **Business** type → add the **WhatsApp** product.
4. **WhatsApp → API Setup** → **Add phone number** → enter the SIM number and its code. Copy the **Phone number ID**, a long number.
5. **WhatsApp Manager → Message templates → Create template**:
   - Category: **Utility**. Name: `cvi_task`. Language: **Arabic**.
   - Body, exactly:
     ```
     مرحباً {{1}}،
     {{2}}:
     «{{3}}»
     موعد التسليم: {{4}}
     افتح المهمة من الزر أدناه.
     ```
   - Sample values: `أحمد` / `محمود كلّفك بمهمة جديدة` / `مخطط الطابق الأول` / `الاثنين، ١٤ كانون الأول في ٤:٠٠ م`
   - Button: **Visit website**, text `فتح المهمة`, URL type **Dynamic**: `https://cvi-task-manager.pages.dev/?task={{1}}`, sample `https://cvi-task-manager.pages.dev/?task=11111111-2222-3333-4444-555555555555`
   - Submit. Approval usually takes minutes to a day.
6. **Business settings → Users → System users** → add an admin system user → **Assign assets**: the app (full control) and the WhatsApp account (full control) → **Generate token** with `whatsapp_business_messaging` and `whatsapp_business_management`, expiry **Never**. Copy the token. Never commit it.
7. **WhatsApp → Payment settings**: add a card. Meta charges per message delivered; see the current rate for Iraq on Meta's pricing page.

### B. Supabase

1. Run `supabase/migrations/0032_whatsapp.sql` in the SQL editor.
2. **Edge Functions → Secrets**: add
   - `WHATSAPP_TOKEN` = the token from A6
   - `WHATSAPP_PHONE_ID` = the Phone number ID from A4
   - optional: `WHATSAPP_TEMPLATE` (default `cvi_task`), `WHATSAPP_LANG` (default `ar`), `WHATSAPP_API_VERSION` (default `v23.0`)
3. Redeploy `send-push` with the current `supabase/functions/send-push/index.ts`.

### Check

Give a test task to someone whose phone number is on the People page. Then in the SQL editor:

```sql
select created_at, kind, whatsapp from public.notifications
 where kind in ('assigned','tagged') order by created_at desc limit 5;
```

`sent` means Meta took it. `no phone` means the People page has no number for them. `error 401` means the token is wrong or has expired. `error 400 … template` means the template name or language is wrong, or the template isn't approved yet.
