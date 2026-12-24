-- ============================================================================
-- Arena OS — 0190 branches.city
--
-- The booking SMS names the venue as "<business>, <city>". The city belongs to
-- the BRANCH (every booking already has a branch_id), so one business with
-- branches in two cities sends the right one. Optional: existing rows stay NULL
-- and the SMS falls back to the business name alone. No backfill.
--
-- Purely additive. The CHECK mirrors lib/settings/business-profile.ts (cityField):
-- 1-60 characters when set, never an empty or whitespace-only string.
-- ============================================================================
alter table public.branches add column if not exists city text;

alter table public.branches drop constraint if exists branches_city_length;
alter table public.branches add constraint branches_city_length
  check (city is null or char_length(btrim(city)) between 1 and 60);
