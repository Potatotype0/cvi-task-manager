# CVI Tasks v0.1

Team task and project manager for CVI Arch. Arabic first (right-to-left) with English, Baghdad time, Saturday–Thursday work week.

**Stack:** Vite + React + TypeScript, Tailwind, Radix/shadcn-style components, TanStack Query, dnd-kit, tiptap, i18next, Supabase (Postgres, Auth, Storage, Row Level Security).

## Folders

| Folder | What's in it |
|---|---|
| `src/app` | Start-up, page routes, layout |
| `src/features` | `auth`, `people`, `projects`, `tasks`, `comments`: screens + data hooks |
| `src/components/ui` | Buttons, dialogs, menus and other building blocks |
| `src/lib` | Database connection, dates (Baghdad, Sat–Thu), permissions, types |
| `src/i18n` | `ar.json`, `en.json`: every word on screen |
| `src/styles/theme.css` | Brand colours (charcoal + gold). Change the brand here |
| `supabase/migrations` | Database changes, run in number order |
| `supabase/seed` | Demo data, staging only |
| `tests` | `unit` (dates, permissions) and `db` (security rules on a real Postgres in memory) |
| `legacy-v1` | The old app, for reference only. Deleted at launch |

## Two databases

| | Supabase project | Env file | Used by |
|---|---|---|---|
| Staging | `cviarch-staging` | `.env.development.local` | `npm run dev`: testing with demo data |
| Live | `cviarch-task-manager` | `.env.production` | `npm run build`: the real app |

Both files hold only the **public** anon key. Never put the `service_role` key or database password in any file here.

## Set up staging

1. Create a free Supabase project named `cviarch-staging`.
2. SQL Editor → paste and run `supabase/migrations/0001_core.sql`.
3. SQL Editor → paste and run `supabase/seed/staging-seed.sql` (10 people, 3 projects, 60 tasks; every password is `demo1234`).
4. Authentication → Sign In / Providers → turn **off** "Confirm email" and keep sign-ups allowed (only invited usernames can register).
5. Copy `.env.example` to `.env.development.local` and fill in the staging URL and anon key.
6. `npm install`, then `npm run dev`.

## Commands

```
npm run dev        # app against staging
npm test           # unit + database security tests (no internet needed)
npm run typecheck
npm run build      # production build against the live database
```
