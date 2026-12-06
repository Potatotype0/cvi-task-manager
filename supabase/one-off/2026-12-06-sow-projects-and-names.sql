-- =====================================================================
--  One-off (2026-12-06): projects from the office SOW list + full names.
--
--  Source: P:\CVI\CVI_SOW_Tracker.xlsx, sheet "SOW Tracker".
--  Only Not Started / In Progress / On Hold rows (66 projects);
--  Done, Out of Scope and Wrong are left out.
--    Not Started -> planning,  In Progress -> active,
--    On Hold     -> on_hold (paused on its "Last Activity" date, pause note
--                   = its Notes cell, e.g. "contract" / "money").
--  Code = the folder prefix, e.g. 004-RES-ZRC.
--
--  BEFORE this: run migrations/0014_services_type.sql on its own.
--  Safe to run twice: existing codes are skipped, names are just set again.
--  Sign-in accounts are NOT created here: new people go through
--  الأشخاص -> استيراد قائمة in the app (it makes their passwords).
-- =====================================================================

-- 1) Full names for people who already have an account (matched by username).
with names(username, full_name) as (values
  ('laith', 'ليث رائد'),
  ('nawar', 'نوار عباس'),
  ('aws', 'أوس سرمد'),
  ('mahmood', 'محمود حسن'),
  ('adel', 'عادل حسن'),
  ('ali', 'علي إياد'),
  ('yasser', 'ياسر هيثم'),
  ('mohammed', 'محمد جواد'),
  ('mustafa', 'مصطفى حبيب'),
  ('murtadha', 'مرتضى حسن'),
  ('karrar', 'كرار عبد الوهاب'),
  ('mariam', 'مريم عصام')
)
update public.profiles p set full_name = n.full_name
  from names n where p.username = n.username and p.full_name is distinct from n.full_name;

with names(username, full_name) as (values
  ('laith', 'ليث رائد'),
  ('nawar', 'نوار عباس'),
  ('aws', 'أوس سرمد'),
  ('mahmood', 'محمود حسن'),
  ('adel', 'عادل حسن'),
  ('ali', 'علي إياد'),
  ('yasser', 'ياسر هيثم'),
  ('mohammed', 'محمد جواد'),
  ('mustafa', 'مصطفى حبيب'),
  ('murtadha', 'مرتضى حسن'),
  ('karrar', 'كرار عبد الوهاب'),
  ('mariam', 'مريم عصام')
)
update public.invites i set full_name = n.full_name
  from names n where i.username = n.username and i.full_name is distinct from n.full_name;

-- 2) Projects.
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

-- 3) Check. Expect projects_from_sow = 66. "still_to_add" lists who
--    has no account yet: paste those lines into استيراد قائمة.
select
  (select count(*) from public.projects where code ~ '^[0-9]{3}-[A-Z]{3}-') as projects_from_sow,
  (select string_agg(n.username || ', ' || n.full_name, E'\n' order by n.username)
     from (values
  ('laith', 'ليث رائد'),
  ('nawar', 'نوار عباس'),
  ('aws', 'أوس سرمد'),
  ('mahmood', 'محمود حسن'),
  ('adel', 'عادل حسن'),
  ('ali', 'علي إياد'),
  ('yasser', 'ياسر هيثم'),
  ('mohammed', 'محمد جواد'),
  ('mustafa', 'مصطفى حبيب'),
  ('murtadha', 'مرتضى حسن'),
  ('karrar', 'كرار عبد الوهاب'),
  ('mariam', 'مريم عصام')
     ) n(username, full_name)
     where not exists (select 1 from public.profiles p where p.username = n.username)) as still_to_add;
