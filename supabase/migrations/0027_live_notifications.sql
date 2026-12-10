-- ============================================================================
--  0027 — notifications arrive live in the app.
--
--  A mention already goes to the phone (send-push webhook on notifications).
--  With the table in Realtime, the open app also shows it at once. Row-level
--  security still applies: each person only receives their own rows.
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication ' || 'supabase_realtime add table public.notifications';
  end if;
end $$;
