-- =====================================================================
--  CVI Tasks v0.1 — live updates.
--  Every table the screens read announces its changes (Supabase Realtime),
--  so open screens refresh by themselves. Row-level security still decides
--  who receives what. Safe to run twice; does nothing without Realtime.
-- =====================================================================
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['tasks','task_people','projects','project_rounds','requests','comments',
                           'checklist_items','task_deliverables','extension_requests','task_labels','profiles'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute 'alter publication ' || 'supabase_realtime add table public.' || quote_ident(t);
    end if;
  end loop;
end $$;
