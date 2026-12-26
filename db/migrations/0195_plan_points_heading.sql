-- ============================================================================
-- Arena OS — 0195 plan card heading above the points
--
-- The line above a plan card's bullet points ("EVERYTHING IN LITE, PLUS").
-- Descriptive only. NULL = use the automatic "Everything in <lower plan>, plus".
-- Idempotent and reversible.
-- ============================================================================
alter table public.plans add column if not exists highlights_heading text;

do $$ begin
  alter table public.plans add constraint plans_highlights_heading_len
    check (highlights_heading is null or (length(btrim(highlights_heading)) between 1 and 60));
exception when duplicate_object then null; end $$;

-- ROLLBACK (manual):
-- alter table public.plans drop constraint if exists plans_highlights_heading_len,
--   drop column if exists highlights_heading;
