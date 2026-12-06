-- =====================================================================
--  0014 — "Services" project type  (2026-12-06)
--
--  The office's project list (P:\CVI\CVI_SOW_Tracker.xlsx) sorts work
--  into Residential, Commercial, Industrial and Services. The app had no
--  Services type (schools, parks, clinics, government buildings).
--
--  Run this ALONE first: Postgres can't use a new enum value in the
--  same paste that adds it.
-- =====================================================================

alter type public.project_type add value if not exists 'services';
