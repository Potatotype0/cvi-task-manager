-- 0035: the companies the office always works with (owner's call, 2026-12-14).
--
-- A company can be set on a project (its tasks count for that company) and on any task
-- directly, for work that is not a project (a brochure, a portfolio). A task's company is its
-- own company, or else its project's company. The company page lists its projects and its
-- active and finished tasks.
--
-- Everyone signed in can read the list; the managers add, edit and archive companies.
-- Safe to run again.

create table if not exists public.companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 120),
  phone       text,
  notes       text,
  archived_at timestamptz,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists companies_name_idx on public.companies (lower(trim(name)));

alter table public.projects add column if not exists company_id uuid references public.companies(id) on delete set null;
alter table public.tasks    add column if not exists company_id uuid references public.companies(id) on delete set null;
create index if not exists projects_company_idx on public.projects (company_id);
create index if not exists tasks_company_idx on public.tasks (company_id);

alter table public.companies enable row level security;
drop policy if exists co_read on public.companies;
create policy co_read on public.companies for select to authenticated using (public.my_role() is not null);
drop policy if exists co_write on public.companies;
create policy co_write on public.companies for all to authenticated
  using (public.is_manager_any()) with check (public.is_manager_any());

grant select, insert, update, delete on public.companies to authenticated;

notify pgrst, 'reload schema';
