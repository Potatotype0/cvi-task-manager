-- =====================================================================
--  STAGING ONLY — demo data: 10 people, 3 projects, 60 tasks.
--  Run in the cviarch-staging SQL Editor AFTER all files in migrations/.
--  Every demo account's password is  demo1234  (visible on the People page).
--  Never run this on the live database.
-- =====================================================================

do $$
declare
  people text[][] := array[
    ['admin',    'مدير النظام',       'admin',       null],
    ['mustafa',  'مصطفى أحمد',        'top_manager', null],
    ['zahraa',   'زهراء كاظم',        'manager',     'Office'],
    ['hussein',  'حسين علي',          'manager',     'Site'],
    ['karrar',   'كرار علي',          'member',      'Office'],
    ['sara',     'Sara Hassan',       'member',      'Office'],
    ['ahmed',    'أحمد جاسم',         'member',      'Site'],
    ['noor',     'نور الهدى',         'member',      'Office'],
    ['ali.k',    'علي كريم',          'member',      'Site'],
    ['maryam',   'Maryam Saleh',      'member',      'Site']
  ];
  p text[];
  v_id uuid;
  v_email text;
begin
  foreach p slice 1 in array people loop
    v_email := p[1] || '@cvi-tasks.local';
    if exists (select 1 from auth.users where email = v_email) then continue; end if;
    insert into public.invites (username, full_name, role, phone)
    values (p[1], p[2], p[3]::public.user_role, '0770 123 45' || lpad((random()*99)::int::text, 2, '0'))
    on conflict (username) do update set full_name = excluded.full_name, role = excluded.role;
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
            extensions.crypt('demo1234', extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text,
            jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
    insert into public.account_passwords (username, password) values (p[1], 'demo1234')
    on conflict (username) do update set password = excluded.password;
    if p[4] is not null then
      insert into public.profile_labels (profile_id, label_id)
      select v_id, id from public.labels where kind = 'team' and name_en = p[4] on conflict do nothing;
      update public.labels set manager_id = v_id where kind = 'team' and name_en = p[4] and p[3] = 'manager';
    end if;
  end loop;
end $$;

-- Projects (phases and columns are created automatically)
insert into public.projects (code, name, client_name, location, type, status, start_date, end_date, budget_hours, lead_id, created_by)
select x.code, x.name, x.client, x.loc, x.type::public.project_type, 'active', current_date - 40, current_date + 120, x.budget,
       (select id from public.profiles where username = x.lead),
       (select id from public.profiles where username = 'admin')
from (values
  ('CVI-25-014', 'مجمع الإمام الحسن السكني', 'شركة الرافدين للاستثمار', 'كربلاء', 'residential', 900, 'zahraa', 'Office'),
  ('CVI-25-021', 'Al-Mansour Office Fit-out', 'Zain Iraq', 'Baghdad – Al-Mansour', 'interior', 420, 'mustafa', 'Office'),
  ('CVI-25-030', 'مستشفى الحلة التخصصي', 'وزارة الصحة', 'بابل', 'commercial', 1500, 'hussein', 'Site')
) as x(code, name, client, loc, type, budget, lead, dept)
where not exists (select 1 from public.projects where code = x.code);

-- 60 tasks: 20 per project, spread over phases, statuses, priorities and people
do $$
declare
  titles text[] := array[
    'إظهار اللوبي الرئيسي 4K render', 'Facade details sheet A-301', 'مراجعة مخططات الكهرباء', 'Site visit report — week 45',
    'تنسيق فتحات MEP مع الإنشائي', 'Ceiling layout ground floor', 'تحديث جدول الأبواب والشبابيك', 'Material board for client meeting',
    'مخطط الموقع العام 1:500', 'Bathroom shop drawings', 'حساب كميات البلاط', 'Stair section S-02',
    'Lighting concept presentation', 'تقرير ضبط الجودة للخرسانة', 'Revise kitchen elevations (client comments)', 'مخططات الواجهات الجانبية',
    'Fire escape plan', 'إعداد مستندات المناقصة', 'Landscape planting plan', 'جولة إشراف وتصوير الموقع'
  ];
  pr record;
  members uuid[];
  i int;
  v_task uuid;
  v_status public.task_status;
  v_due timestamptz;
  v_phase uuid;
  v_creator uuid;
begin
  for pr in select id, lead_id from public.projects where code like 'CVI-25-%' loop
    if exists (select 1 from public.tasks where project_id = pr.id) then continue; end if;
    select array_agg(id order by random()) into members from public.profiles where role = 'member';
    v_creator := pr.lead_id;
    for i in 1..20 loop
      v_status := (array['todo','todo','in_progress','in_progress','in_review','done'])[1 + (i % 6)]::public.task_status;
      v_due := (current_date + ((i * 3) % 25) - 8) + time '13:00';  -- 16:00 Baghdad
      select id into v_phase from public.project_phases where project_id = pr.id order by position offset (i % 4) limit 1;
      insert into public.tasks (title, project_id, phase_id, status, priority, due_at, estimate_hours, created_by, given_by, reviewer_id, assignee_id, tags, sort_order)
      values (titles[i], pr.id, v_phase, v_status,
              (array['urgent','high','medium','medium','low'])[1 + (i % 5)]::public.task_priority,
              v_due, (i % 8) + 2, v_creator, v_creator, v_creator, members[1 + (i % array_length(members, 1))],
              case when i % 4 = 0 then array['render'] when i % 5 = 0 then array['client', 'revision'] else '{}' end, i)
      returning id into v_task;
      if i % 3 = 0 then
        insert into public.task_people (task_id, user_id, added_by)
        values (v_task, members[1 + ((i + 2) % array_length(members, 1))], v_creator)
        on conflict do nothing;
      end if;
      if i % 4 = 1 then
        insert into public.checklist_items (task_id, position, text, required, needs_proof, done)
        values (v_task, 0, 'مراجعة المقاييس والأبعاد', true, false, v_status in ('in_review','done')),
               (v_task, 1, 'Export PDF + DWG', true, true, false),
               (v_task, 2, 'إرسال نسخة للعميل', false, false, false);
        update public.checklist_items set proof_path = v_task || '/demo.jpg', done = true
         where task_id = v_task and needs_proof and (select status from public.tasks where id = v_task) in ('in_review','done');
      end if;
      if i % 5 = 2 then
        insert into public.comments (task_id, author_id, body)
        values (v_task, members[1 + (i % array_length(members, 1))], 'تم رفع النسخة الأولى، بانتظار الملاحظات 👍');
      end if;
    end loop;
  end loop;
end $$;

-- v0.1 life-cycle demo: one paused project, one closed project (R1) with its history, two requests.
do $$
declare
  v_lead uuid := (select id from public.profiles where username = 'zahraa');
  v_member uuid := (select id from public.profiles where username = 'karrar');
  v_site uuid := (select id from public.profiles where username = 'ali.k');
  v_closed uuid;
  v_paused uuid;
  i int;
begin
  if exists (select 1 from public.projects where code in ('CVI-24-007', 'CVI-24-040')) then return; end if;

  insert into public.projects (code, name, client_name, location, type, status, start_date, lead_id, created_by,
                               paused_at, pause_note, created_at)
  values ('CVI-24-040', 'فيلا الجادرية', 'السيد كاظم الموسوي', 'بغداد – الجادرية', 'residential', 'on_hold', current_date - 70, v_lead, v_lead,
          now() - interval '33 days', 'بانتظار موافقة البلدية على الارتداد الأمامي. المخططات المعمارية جاهزة حتى المرحلة الثالثة.',
          now() - interval '70 days')
  returning id into v_paused;
  insert into public.tasks (title, project_id, status, priority, due_at, created_by, given_by, reviewer_id, assignee_id, approval_required, completed_at)
  values ('المخطط المعماري – المرحلة الثالثة', v_paused, 'done', 'high', now() - interval '40 days', v_lead, v_lead, v_lead, v_member, false, now() - interval '38 days'),
         ('Facade options for the client', v_paused, 'done', 'medium', now() - interval '36 days', v_lead, v_lead, v_lead, v_member, false, now() - interval '35 days'),
         ('مخطط الارتداد المعدّل للبلدية', v_paused, 'todo', 'urgent', now() + interval '5 days', v_lead, v_lead, v_lead, v_member, true, null);
  -- Inserting as done stamps completed_at = now(); set the real finish times.
  update public.tasks set completed_at = due_at + interval '1 day' where project_id = v_paused and status = 'done';

  insert into public.projects (code, name, client_name, location, type, status, start_date, end_date, lead_id, created_by, created_at)
  values ('CVI-24-007', 'Karada Clinic Fit-out', 'Dr. Huda Salih', 'Baghdad – Karada', 'interior', 'active', current_date - 300, current_date - 120,
          v_lead, v_lead, now() - interval '300 days')
  returning id into v_closed;
  for i in 1..4 loop
    insert into public.tasks (title, project_id, status, priority, due_at, created_by, given_by, reviewer_id, assignee_id,
                              approval_required, completed_at)
    values ((array['Reception desk details', 'مخطط الإنارة', 'Material schedule', 'تسليم المخططات النهائية'])[i], v_closed, 'done', 'medium',
            now() - interval '130 days' + (i || ' days')::interval, v_lead, v_lead, v_lead, v_member, false,
            now() - interval '125 days' + (i || ' days')::interval);
  end loop;
  update public.tasks set completed_at = due_at + interval '5 days' where project_id = v_closed;
  update public.project_rounds set closed_at = now() - interval '120 days', closed_by = v_lead,
         close_note = 'Handed over to the client; snag list closed.'
   where project_id = v_closed;
  update public.projects set status = 'completed' where id = v_closed;

  insert into public.requests (from_id, to_id, title, note, needed_by)
  values (v_member, v_site, 'صور الموقع للبلوك B', 'قبل اجتماع العميل يوم الخميس', now() + interval '2 days'),
         (v_site, v_member, 'Updated stair section PDF', null, now() + interval '1 day');
end $$;

select (select count(*) from public.profiles) as people,
       (select count(*) from public.projects) as projects,
       (select count(*) from public.tasks) as tasks;
