-- 0031: team managers pick their own team (owner's call, 2026-12-13).
--
-- Adel runs the Office team and Reda the Site team (labels.manager_id). Until now only the
-- admin could put people in a team. Now a team's manager can add or remove members of their
-- own team themselves, from the "فريقي" page. Only active people with the member role can be
-- added this way; managers, the top manager and the admin stay the admin's job.
--
-- Nothing else changes: everyone keeps the right to give tasks as before (0016). The team is
-- used to group the lists (my team first), not to limit who can be given a task.

create or replace function public.manages_team(p_label uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.labels l where l.id = p_label and l.kind = 'team' and l.manager_id = auth.uid())
$$;

create or replace function public.is_plain_member(p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_profile and p.active and p.role::text = 'member')
$$;

revoke all on function public.manages_team(uuid), public.is_plain_member(uuid) from public;
grant execute on function public.manages_team(uuid), public.is_plain_member(uuid) to authenticated;

drop policy if exists pl_team_add on public.profile_labels;
create policy pl_team_add on public.profile_labels for insert to authenticated
  with check (public.manages_team(label_id) and public.is_plain_member(profile_id));

drop policy if exists pl_team_remove on public.profile_labels;
create policy pl_team_remove on public.profile_labels for delete to authenticated
  using (public.manages_team(label_id) and public.is_plain_member(profile_id));

notify pgrst, 'reload schema';
