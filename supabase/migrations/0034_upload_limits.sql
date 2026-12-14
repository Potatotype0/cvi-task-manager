-- 0034: file size limits that match the Supabase plan, so uploads never stop by surprise
-- (owner's call, 2026-12-14).
--
-- Supabase free plan: 1 GB of files in all, 50 MB per file at most. The app keeps one file to
-- 10 MB (photos are shrunk first; big drawings go to pCloud as a link) and now:
--   * the storage buckets refuse anything over 10 MB themselves, not only the app;
--   * storage_usage() tells the app how full the 1 GB is, so it warns the managers early
--     and stops new uploads with a clear message just before the plan's limit.
-- Safe to run again.

update storage.buckets set file_size_limit = 10 * 1024 * 1024
 where id in ('task-files', 'request-files');

-- Bytes used by every stored file, and the plan's limit.
create or replace function public.storage_usage()
returns table (used_bytes bigint, limit_bytes bigint)
language sql stable security definer set search_path = public, storage as $$
  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)::bigint,
         (1024::bigint * 1024 * 1024)
    from storage.objects o
$$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;

notify pgrst, 'reload schema';
