-- 0036: unlisted tasks (drafts) and presets (owner's call, 2026-12-14).
--
-- المسودات: a private place to prepare tasks before anyone sees them. A draft is only seen by
-- the person who made it; it is not a task yet, so it sends no notification and never shows
-- in lists, reports or summaries. Publishing turns it into a real task, given to the people
-- and with the deadline chosen then, in one step (publish_drafts). A published task's title
-- starts with its sub-section (or section): "Plan · Ground Floor".
--
-- القوالب (presets): a reusable list of work, like the villa drawing list
-- (section / sub-section / title, with who usually does each item). Applying a preset to a
-- project or company makes one draft per item, ready to check, date and publish.
-- The managers make and edit presets; everyone with a draft list can use them.
-- Safe to run again.

-- ---------------------------------------------------------------------
--  Drafts
-- ---------------------------------------------------------------------
create table if not exists public.task_drafts (
  id                    uuid primary key default gen_random_uuid(),
  created_by            uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  title                 text not null check (length(trim(title)) between 1 and 500),
  notes                 text,
  project_id            uuid references public.projects(id) on delete cascade,
  company_id            uuid references public.companies(id) on delete set null,
  section               text,
  sub_section           text,
  position              double precision not null default extract(epoch from now()),
  doers                 uuid[] not null default '{}',
  owners                uuid[] not null default '{}',
  due_at                timestamptz,
  priority              public.task_priority not null default 'medium',
  approval_required     boolean not null default true,
  required_deliverables text[] not null default '{}'
    check (required_deliverables <@ array['file','link','answer']),
  created_at            timestamptz not null default now()
);
create index if not exists task_drafts_mine_idx on public.task_drafts (created_by, position);

alter table public.task_drafts enable row level security;
drop policy if exists drafts_own on public.task_drafts;
create policy drafts_own on public.task_drafts for all to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid() and public.my_role() is not null);
grant select, insert, update, delete on public.task_drafts to authenticated;

-- Publish my drafts as real tasks. Doers / people in charge / deadline given here replace the
-- draft's own when not empty. Returns the new task ids in the drafts' order.
create or replace function public.publish_drafts(p_drafts uuid[], p_doers uuid[] default null,
                                                 p_owners uuid[] default null, p_due timestamptz default null)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  d public.task_drafts;
  v_doers uuid[]; v_owners uuid[]; v_due timestamptz; v_id uuid;
  v_ids uuid[] := '{}';
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Only signed-in staff can publish'; end if;
  for d in select * from public.task_drafts
            where id = any(coalesce(p_drafts, '{}')) and created_by = auth.uid()
            order by array_position(p_drafts, id)
  loop
    v_doers  := case when coalesce(array_length(p_doers, 1), 0) > 0 then p_doers else d.doers end;
    v_owners := case when coalesce(array_length(p_owners, 1), 0) > 0 then p_owners else d.owners end;
    v_due    := coalesce(p_due, d.due_at);
    if d.project_id is not null and not public.can_see_project(d.project_id) then
      raise exception 'Only people on the project can add tasks to it';
    end if;
    -- The usual rules still apply: who may be given work, and a deadline for someone else.
    insert into public.tasks (title, description, project_id, company_id, priority, due_at,
                              approval_required, required_deliverables, assignee_id, reviewer_id, created_by)
    -- "Plan · Ground Floor": the sub-section (or section) keeps the item readable outside the list.
    values (concat_ws(' · ', coalesce(nullif(trim(d.sub_section), ''), nullif(trim(d.section), '')), d.title),
            case when coalesce(trim(d.notes), '') = '' then null
                 else jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object(
                        'type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', d.notes))))) end,
            d.project_id, d.company_id, d.priority, v_due, d.approval_required, d.required_deliverables,
            v_doers[1], case when d.approval_required then coalesce(v_owners[1], auth.uid()) end, auth.uid())
    returning id into v_id;
    if coalesce(array_length(v_doers, 1), 0) > 1 or coalesce(array_length(v_owners, 1), 0) > 0 then
      perform public.set_task_team(v_id, v_doers, v_owners);
    end if;
    delete from public.task_drafts where id = d.id;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end $$;
revoke all on function public.publish_drafts(uuid[], uuid[], uuid[], timestamptz) from public, anon;
grant execute on function public.publish_drafts(uuid[], uuid[], uuid[], timestamptz) to authenticated;

-- ---------------------------------------------------------------------
--  Presets
-- ---------------------------------------------------------------------
-- items: [{ "section": "ARCHITECTURAL", "sub": "Plan", "title": "Ground Floor", "doers": [uuid…] }]
create table if not exists public.task_presets (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 120),
  items      jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.task_presets enable row level security;
drop policy if exists presets_read on public.task_presets;
create policy presets_read on public.task_presets for select to authenticated using (public.my_role() is not null);
drop policy if exists presets_write on public.task_presets;
create policy presets_write on public.task_presets for all to authenticated
  using (public.is_manager_any()) with check (public.is_manager_any());
grant select, insert, update, delete on public.task_presets to authenticated;

-- The office's villa drawing list, as the first preset (people are picked in the app).
insert into public.task_presets (name, items, created_by)
select 'Villa drawing list · قائمة مخططات الفيلا', jsonb_agg(jsonb_build_object('section', s, 'sub', sub, 'title', title, 'doers', '[]'::jsonb) order by n), null
from (values
  (1,  'ARCHITECTURAL', 'Mood board',  'House mood board idea for plan'),
  (2,  'ARCHITECTURAL', 'Mood board',  'Elevation mood board idea for plan'),
  (3,  'ARCHITECTURAL', 'Plan',        'Ground Floor'),
  (4,  'ARCHITECTURAL', 'Plan',        'First Floor'),
  (5,  'ARCHITECTURAL', 'Plan',        'Second Floor'),
  (6,  'ARCHITECTURAL', 'Plan',        'Furniture Layout (Furnished) Plan'),
  (7,  'ARCHITECTURAL', 'Façade',      'Façade'),
  (8,  'ARCHITECTURAL', 'Façade',      'First Shot'),
  (9,  'ARCHITECTURAL', 'Façade',      'Second Shot'),
  (10, 'ARCHITECTURAL', 'Façade',      'Third Shot'),
  (11, 'ARCHITECTURAL', 'Interior',    'Interior Design – Ground Floor'),
  (12, 'ARCHITECTURAL', 'Interior',    'Interior Design – First Floor'),
  (13, 'ARCHITECTURAL', 'Interior',    'Interior Design – Second Floor'),
  (14, 'ARCHITECTURAL', 'Interior',    'Interior Renderings'),
  (15, 'ARCHITECTURAL', 'Interior',    'Interior Details'),
  (16, 'ARCHITECTURAL', 'Detail plan', 'Wall Details'),
  (17, 'ARCHITECTURAL', 'Detail plan', 'Bathroom Details'),
  (18, 'ARCHITECTURAL', 'Detail plan', 'Walls / Partition Plan'),
  (19, 'ARCHITECTURAL', 'Detail plan', 'Sections Plan 1'),
  (20, 'ARCHITECTURAL', 'Detail plan', 'Sections Plan 2'),
  (21, 'ARCHITECTURAL', 'Detail plan', 'Floor Tiling (Porcelain) Plan'),
  (22, 'ARCHITECTURAL', 'Detail plan', 'Wall Tiling (Porcelain) Plan'),
  (23, 'ARCHITECTURAL', 'Detail plan', 'Architectural Details Plan'),
  (24, 'ARCHITECTURAL', 'Detail plan', 'Material Selection Schedule'),
  (25, 'ARCHITECTURAL', 'Detail plan', 'Reflected Ceiling Plan'),
  (26, 'ARCHITECTURAL', 'Detail plan', 'Doors & Windows Schedule'),
  (27, 'ARCHITECTURAL', 'Detail plan', 'Elevation Plan 1'),
  (28, 'ARCHITECTURAL', 'Detail plan', 'Elevation Plan 2'),
  (29, 'ELECTRICAL',    '',            'Distribution Board (Panel) Plan'),
  (30, 'ELECTRICAL',    '',            'Lighting Plan'),
  (31, 'ELECTRICAL',    '',            'Power Sockets (Outlets) Plan'),
  (32, 'ELECTRICAL',    '',            'Electrical Pipe Plan'),
  (33, 'ELECTRICAL',    '',            'Solar System'),
  (34, 'ELECTRICAL',    'FTTH',        'TV / Satellite Plan'),
  (35, 'ELECTRICAL',    'FTTH',        'CCTV Cameras Plan'),
  (36, 'ELECTRICAL',    'FTTH',        'Sound System (AV)'),
  (37, 'MECHANICAL',    '',            'Drainage Plan'),
  (38, 'MECHANICAL',    '',            'Water Supply Plan'),
  (39, 'MECHANICAL',    '',            'HVAC / Air Conditioning Plan'),
  (40, 'MECHANICAL',    '',            'Garden Irrigation & Water Fountains Plan'),
  (41, 'MECHANICAL',    '',            'Water Filtration & Pure Water Plan'),
  (42, 'STRUCTURE',     '',            'Raft Plan'),
  (43, 'STRUCTURE',     '',            'Flat Slab Plan'),
  (44, 'STRUCTURE',     '',            'Columns & Beams Plan')
) as v(n, s, sub, title)
where not exists (select 1 from public.task_presets where name = 'Villa drawing list · قائمة مخططات الفيلا');

notify pgrst, 'reload schema';
