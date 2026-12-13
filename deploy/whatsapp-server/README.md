# Free WhatsApp sender for CVI Tasks

The app sends one WhatsApp message when someone is given a task or added to one. It sends from the **company's own WhatsApp number**, linked once by QR code like WhatsApp Web.

The sending program is **WAHA** (free version). It runs on a free **Oracle Cloud "Always Free"** server, all the time. There's no monthly cost and no limit of chats.

**Risk:** WhatsApp doesn't allow unofficial tools like this, so it can block the number. Few messages, only to staff, keeps the risk low. If the number matters a lot, link a spare one.

Time: about 30 minutes, once.

## 1. Oracle account (free)

1. Go to <https://signup.cloud.oracle.com> and sign up.
   - Home region: pick one near Iraq that has free servers, for example **UAE East (Dubai)** or **Germany Central (Frankfurt)**. It can't be changed later.
   - Oracle asks for a card to check you're a real person. The free tier is not charged. Don't upgrade to "Pay As You Go".

## 2. Create the server

1. In the Oracle console: **☰ → Compute → Instances → Create instance**.
2. Name: `cvi-whatsapp`.
3. **Image and shape → Edit:**
   - Image: **Canonical Ubuntu** (22.04 or 24.04).
   - Shape: **VM.Standard.E2.1.Micro** (it says "Always Free-eligible").
4. **Networking:** keep the new virtual cloud network, and make sure **Assign a public IPv4 address** is on.
5. **Add SSH keys:** choose **Generate a key pair for me** and click **Save private key**. Keep the file somewhere safe; you won't need it unless something goes wrong.
6. **Show advanced options → Management → Initialization script → Paste cloud-init script.** Open `deploy/whatsapp-server/cloud-init.sh`, **change the `KEY=` password on line 11** (letters and digits, 20+ characters), then copy the whole file and paste it there.
7. Click **Create**. Wait until the status is **Running**, then copy the **Public IP address** from the instance page, for example `141.147.10.20`.

## 3. Open the web ports

1. On the instance page, click the **Subnet** link, then the **Default Security List**.
2. **Add Ingress Rules**, twice:
   - Source CIDR `0.0.0.0/0`, IP protocol **TCP**, destination port **80**
   - Source CIDR `0.0.0.0/0`, IP protocol **TCP**, destination port **443**

## 4. Link the company WhatsApp

Wait about 5 minutes after the server started, so the script can finish.

1. The server's address is the public IP with dashes and `.sslip.io`. For `141.147.10.20` it's:
   `https://141-147-10-20.sslip.io/dashboard`
   Open it in Chrome. Sign in with user `admin` and the `KEY` password.
2. If it asks for the server: URL `https://141-147-10-20.sslip.io`, API key = the `KEY` password.
3. Start the session named **default** (it may already be there). When it shows **SCAN_QR_CODE**, open the QR code.
4. On the phone with the company WhatsApp: **Settings → Linked devices → Link a device**, scan the code. The session turns **WORKING**.

## 5. Connect the app

In Supabase (cviarch-staging):

1. **Edge Functions → Secrets**, add:
   - `WAHA_URL` = `https://141-147-10-20.sslip.io` (your address, no `/dashboard`)
   - `WAHA_KEY` = the `KEY` password
2. **SQL editor:** run `supabase/migrations/0032_whatsapp.sql` if not done yet.
3. **Edge Functions → send-push:** paste the current `supabase/functions/send-push/index.ts` and deploy. Pushing to GitHub does **not** update this function.

## 6. Test

Give a test task to someone whose phone number is on the People page. Then in the SQL editor:

```sql
select created_at, kind, whatsapp from public.notifications
 where kind in ('assigned','tagged') order by created_at desc limit 5;
```

- `sent`: the message went out.
- `no phone`: the People page has no number for that person.
- Empty: the secrets aren't set, or send-push wasn't redeployed.
- `error 401`: `WAHA_KEY` doesn't match the server's password.
- `error 422` or a message about the session: the phone isn't linked. Scan the QR code again in the dashboard.
- `error: … fetch …` or a timeout: the server is off, or ports 80/443 aren't open (step 3).

## Keep in mind

- The phone with the company WhatsApp should come online now and then, as with WhatsApp Web, or WhatsApp unlinks it after about two weeks.
- Oracle may reclaim an Always Free server that stays almost idle for a long time. If it disappears, repeat steps 2 to 5.
- Don't share the `KEY` password or the dashboard address.
