-- 0037: a profile picture for each person (owner's call, 2026-12-14).
--
-- Pictures live in the public "avatars" bucket at avatars/<person id>/<time>.jpg (the app
-- shrinks them to 256 px first, so each is a few KB). Everyone sets their own picture; the
-- admin can set anyone's. profiles.avatar_path holds the current one.
-- Safe to run again.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects for select to authenticated, anon
  using (bucket_id = 'avatars');
drop policy if exists avatars_write on storage.objects;
create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars'
              and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Set (or clear, with null) a person's picture: yourself, or anyone for the admin.
create or replace function public.set_avatar(p_user uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or (p_user <> auth.uid() and not public.is_admin()) then
    raise exception 'Only the person or the admin can change this picture';
  end if;
  if p_path is not null and split_part(p_path, '/', 1) <> p_user::text then
    raise exception 'Only the person or the admin can change this picture';
  end if;
  update public.profiles set avatar_path = p_path where id = p_user;
end $$;
revoke all on function public.set_avatar(uuid, text) from public, anon;
grant execute on function public.set_avatar(uuid, text) to authenticated;

notify pgrst, 'reload schema';
