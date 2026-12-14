-- =====================================================================
--  One-off (2026-12-14): rebuild after staging was wiped by setup-all.sql.
--
--  The sign-in accounts survived the wipe (auth.users); their app profiles,
--  the projects and the tasks did not, and Supabase Free keeps no backup.
--  This puts back what can be rebuilt:
--    1) a profile for every login that has none (name from the office list,
--       role: mahmood = head of section, adel/reda = managers, admin = admin);
--    2) Adel runs the Office team, Reda the Site team (as before);
--    3) the 66 projects from the 6 December SOW import.
--  Tasks, chats, phone numbers, team members and the password list cannot be
--  rebuilt: re-add them in the app (People page for teams and passwords).
--
--  Safe to run twice. Run it AFTER 0034 … 0038 have all been run.
-- =====================================================================

-- 1) Profiles for logins that lost theirs.
with names(username, full_name, role) as (values
  ('admin',    'مدير النظام',      'admin'),
  ('mahmood',  'محمود حسن',        'top_manager'),
  ('adel',     'عادل حسن',         'manager'),
  ('reda',     'رضا',              'manager'),
  ('laith',    'ليث رائد',         'member'),
  ('nawar',    'نوار عباس',        'member'),
  ('aws',      'أوس سرمد',         'member'),
  ('ali',      'علي إياد',         'member'),
  ('yasser',   'ياسر هيثم',        'member'),
  ('mohammed', 'محمد جواد',        'member'),
  ('mustafa',  'مصطفى حبيب',       'member'),
  ('murtadha', 'مرتضى حسن',        'member'),
  ('karrar',   'كرار عبد الوهاب',  'member'),
  ('mariam',   'مريم عصام',        'member')
)
insert into public.profiles (id, username, full_name, role, department_id)
select u.id,
       lower(split_part(u.email, '@', 1)),
       coalesce(n.full_name, lower(split_part(u.email, '@', 1))),
       coalesce(n.role, 'member')::public.user_role,
       (select id from public.departments where name_en = 'Architecture')
  from auth.users u
  left join names n on n.username = lower(split_part(u.email, '@', 1))
 where u.email like '%@cvi-tasks.local'
on conflict do nothing;

-- Nobody waits for an invite that already has an account.
delete from public.invites i where exists (select 1 from public.profiles p where p.username = i.username);

-- 2) Team leads.
update public.labels set manager_id = (select id from public.profiles where username = 'adel') where kind = 'team' and name_en = 'Office';
update public.labels set manager_id = (select id from public.profiles where username = 'reda') where kind = 'team' and name_en = 'Site';
insert into public.profile_labels (profile_id, label_id)
select p.id, l.id from public.profiles p join public.labels l on l.kind = 'team'
 where (p.username = 'adel' and l.name_en = 'Office') or (p.username = 'reda' and l.name_en = 'Site')
on conflict do nothing;

-- 3) Projects (the 6 December SOW import).
insert into public.projects (code, name, location, type, status, paused_at, pause_note) values
  ('003-RES-KSH', 'Kafeel Student Housing', null, 'residential', 'on_hold', '2026-11-10'::timestamptz, 'contract'),
  ('004-RES-ZRC', 'Al Zareef RC', null, 'residential', 'active', null, null),
  ('006-RES-FTW', 'Al Fayha Towers RC', null, 'residential', 'on_hold', '2026-10-14'::timestamptz, 'contract'),
  ('007-COM-BTH', 'Booth', null, 'commercial', 'active', null, null),
  ('011-SER-7CS', 'SE7EN Castles School', null, 'services', 'on_hold', '2026-10-04'::timestamptz, 'contract'),
  ('015-RES-SRC', 'Al Sadiq RC', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, 'contract'),
  ('016-IND-HWF', 'Alhawra Factory', null, 'industrial', 'active', null, null),
  ('017-IND-BMW', 'Al Bina Almarkazy Workshop', null, 'industrial', 'active', null, null),
  ('019-IND-GLC', 'Glass Factory', null, 'industrial', 'active', null, null),
  ('021-COM-MTB', 'Maytham Al_Tamar Building', null, 'commercial', 'on_hold', '2026-10-04'::timestamptz, null),
  ('022-COM-BMO', 'Al Bina Al Markazy Main Office', null, 'commercial', 'active', null, null),
  ('026-IND-CFF', 'Cattle Feedlot Facility', null, 'industrial', 'active', null, null),
  ('027-RES-KRC', 'Kufa Residential Complex', null, 'residential', 'active', null, null),
  ('028-RES-MHR', 'Al Murtada Horizon Residential', null, 'residential', 'active', null, null),
  ('029-RES-ATC', 'Alsadr Tower Complex', null, 'residential', 'active', null, null),
  ('030-COM-AAB', 'ALBINAA ALMARKAZY BOOTH DESIGN', null, 'commercial', 'planning', null, null),
  ('031-RES-MRC', 'Almurtda 2 Residential Complex', null, 'residential', 'active', null, null),
  ('033-RES-SSM', 'Shekh Sami Al Masoudy', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, null),
  ('034-RES-AJV', 'Abu Jafer Villa', null, 'residential', 'active', null, null),
  ('035-RES-AAG', 'Ahmad Asad Garden', null, 'residential', 'active', null, null),
  ('036-RES-HMA', 'Haj Mohammad Villa', null, 'residential', 'active', null, null),
  ('037-RES-MAV', 'Mohammad Amer Villa', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, null),
  ('040-RES-AFV', 'Abdallah Father Villa 292', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, null),
  ('041-RES-HPF', 'Ahl Al Rasul Mosque', null, 'residential', 'active', null, null),
  ('046-COM-RES', '606 Restaurant', null, 'commercial', 'planning', null, null),
  ('047-RES-DAV', 'DR AAMER VILLA', null, 'residential', 'planning', null, null),
  ('053-RES-ARA', 'Al Arasat Building', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, null),
  ('059-RES-RAD', 'Al-Radhwaniya Complex1', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, null),
  ('062-SER-MRW', 'Mabna Ri''asat Al-Wuzara', null, 'services', 'planning', null, null),
  ('064-RES-QAS', 'Al Qasim Residential Complex', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, 'money'),
  ('066-IND-MIC', 'Medical Industrial Complex', null, 'industrial', 'on_hold', '2026-10-22'::timestamptz, 'money'),
  ('067-RES-TSB', 'Two-Story Bridge Vertical Complex', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, null),
  ('068-RES-HMV', 'Haji Maher Villa', null, 'residential', 'active', null, null),
  ('070-RES-TNJ', 'Teba Al_Najaf RC', null, 'residential', 'on_hold', '2026-10-04'::timestamptz, 'money'),
  ('071-RES-ZFV', 'Zulfiqar Villa', null, 'residential', 'active', null, null),
  ('073-RES-MBV', 'Baqervilla', null, 'residential', 'active', null, null),
  ('076-RES-MVL', '377 M Villa', null, 'residential', 'active', null, null),
  ('078-RES-KHM', 'Karada H20M', null, 'residential', 'planning', null, null),
  ('079-RES-MHA', 'Maitham House', null, 'residential', 'active', null, null),
  ('081-SER-HAN', 'Hawza Al Najaf', null, 'services', 'active', null, null),
  ('087-SER-AAM', 'Ahl Albayt Mosque', null, 'services', 'active', null, null),
  ('088-SER-AML', 'Aljid Mosque', null, 'services', 'active', null, null),
  ('089-SER-MBM', 'Al Mubarqa Mosque', null, 'services', 'on_hold', '2026-10-04'::timestamptz, null),
  ('090-SER-MHM', 'Al Muhsin Mosque', null, 'services', 'on_hold', '2026-10-04'::timestamptz, null),
  ('091-SER-AAR', 'Aal Al-Rasool Mosque – Al-Qahira District', null, 'services', 'active', null, null),
  ('092-SER-SMS', 'Shrine of Imam Al-Mahdi and Imam Al-Sadiq', null, 'services', 'active', null, null),
  ('094-IND-QTE', 'Qataran Energy', null, 'industrial', 'active', null, null),
  ('095-SER-AKS', 'Al Kadhimiya Shrine Clinic', null, 'services', 'active', null, null),
  ('096-RES-NVA', 'Nazemih Villa', null, 'residential', 'active', null, null),
  ('097-SER-IHM', 'Imam Hassan Mousqe', null, 'services', 'planning', null, null),
  ('098-RES-BAS', 'Amara Residentail Complex', null, 'residential', 'active', null, null),
  ('100-SER-HSH', 'Hussainiya Sayid Hussain Al Karbalaiee', null, 'services', 'planning', null, null),
  ('101-RES-YSH', 'YASSER''S HOUSE', 'Najaf', 'residential', 'planning', null, null),
  ('102-RES-BBW', 'BUDOOR BAGHDAD WATER FRONT 400 M', null, 'residential', 'planning', null, null),
  ('105-COM-AMS', 'AL MURTADA sale center', null, 'commercial', 'planning', null, null),
  ('104-RES-GLA', 'Garden Library', null, 'residential', 'planning', null, null),
  ('105-COM-MBA', 'MANAGMENT BUDOOR ALNAJAF', null, 'commercial', 'planning', null, null),
  ('106-RES-OVM', 'omeed villa', 'Baghdad', 'residential', 'planning', null, null),
  ('107-COM-KRR', 'KADHIMIYA RECREATIONAL RESORT', null, 'commercial', 'planning', null, null),
  ('108-COM-MHN', 'MALL & HOTAEL ALNAJAF', 'Najaf', 'commercial', 'planning', null, null),
  ('109-RES-DBR', 'Downtown Baghdad RC', 'Baghdad', 'residential', 'planning', null, null),
  ('110-RES-NHA', 'NAJAF HOUSE 1', 'Najaf', 'residential', 'planning', null, null),
  ('111-COM-OTA', 'One Thousand and One Nights', 'Baghdad', 'commercial', 'planning', null, null),
  ('112-RES-SHA', 'sayid hassanein al gadeer village', null, 'residential', 'planning', null, null),
  ('113-SER-AHP', 'Al-Hilla Pedestrian Bridge', null, 'services', 'planning', null, null),
  ('114-RES-SDT', 'STREET DESIGN', 'Baghdad', 'residential', 'planning', null, null)
on conflict (code) do nothing;

-- 4) Check: people = how many logins now have a profile; projects_from_sow should be 66.
select
  (select count(*) from public.profiles) as people,
  (select string_agg(username || ' · ' || role, ', ' order by username) from public.profiles) as who,
  (select count(*) from public.projects where code ~ '^[0-9]{3}-[A-Z]{3}-') as projects_from_sow;
