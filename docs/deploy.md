# Putting CVI Tasks v0.1 online (free)

These are the owner's steps. Claude can't sign in to Supabase, GitHub or Cloudflare for you. Each step says how Claude can check it after you finish.

## 0. Before anything: make the GitHub repo private

GitHub → `Potatotype0/cvi-task-manager` → Settings → General → Danger Zone → **Change visibility → Private**.

The old GitHub Pages site stops updating once the repo is private on the free plan. The workflow that published it (`.github/workflows/deploy.yml`) is removed in v0.1.

## 1. Test first on the staging database (`cviarch-staging`)

1. Supabase → project **cviarch-staging** → SQL editor.
2. **A database already in use (staging or live): run only the new `supabase/migrations/00xx_*.sql` files, one by one, in number order. Never anything else.**
   `supabase/setup-all.sql` is only for a brand-new, empty Supabase project: it builds everything in one paste and deletes nothing. On a database that already has the app it stops at the first line and changes nothing (rule since 2026-12-14, when the old reset file wiped staging). Rebuild it with `node scripts/build-setup-all.mjs` after changing a migration.
3. Brand-new project only: new query, paste `supabase/seed/staging-seed.sql`, Run.
   The seed creates demo people (password `demo1234`), 5 projects (one paused, one closed) and 67 tasks.
4. Follow `supabase/README-functions.md` on staging: the send-push function, the webhook and the cron.
5. Put the staging address and anon key in `.env.development.local` (gitignored). The keys go in `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`.

Then tell Claude. Claude checks with read-only calls:
- that the new columns exist;
- that the summary function answers;
- that `send-push` answers **400** to an empty call.

Claude then opens the app on staging and clicks through every screen.

## 2. The live database

Do the same as step 1 on the **live** project (`cviarch-task-manager`), with two differences:

- **Do not run the seed.**
- `0001_core.sql` links your existing admin login (`admin@cvi-tasks.local`) back to the admin profile.

Then add the 12 people on the People page, set their team (Site/Office), and pick each team's manager under **Teams and their managers**.

## 3. Cloudflare Pages (free)

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → choose `Potatotype0/cvi-task-manager`.
2. Project name: **`cvi-tasks`**. This gives `https://cvi-tasks.pages.dev`.
3. Production branch: `main`.
4. Build command: `npm run build`. Output directory: `dist`.
5. Environment variables (Production):
   - `VITE_SUPABASE_URL`: the live project URL
   - `VITE_SUPABASE_KEY`: the live **anon** key, which is public
   - `VITE_VAPID_PUBLIC_KEY`: the public key from `.secrets/`
   - `NODE_VERSION`: `20`
6. Save and deploy. After that, every push to `main` publishes a new version.

The `v0.1` work is on branch `v3`. It reaches `main` only when you say so, by merging it.

Claude can then open `https://cvi-tasks.pages.dev` and check that the Arabic login page loads.

A custom domain can be added later under **Custom domains**, without breaking anything.

## 4. Real-phone test (you)

On an iPhone:
1. Open the address in Safari and sign in.
2. Follow the "Add to Home Screen" guide.
3. Open the app from the icon and tap **Turn on** in the notifications bar.
4. From a PC, give that phone's account a task. The notification should arrive.
5. In the task, add a photo as the hand-in, using the camera.
6. Turn on airplane mode and tick a checklist step. The "No signal" bar should show. Turn airplane mode off, and the step should be sent.

Repeat the notification and photo checks on an Android phone.

When all of this works on the live database, the version is tagged `v0.1.0`.
