-- ============================================================================
-- Arena OS — 0193 remove the card-point count cap
--
-- 0192 limited plans.highlights to 12 entries. Card points are descriptive text
-- only (nothing reads them to authorise anything), so the count is no longer
-- capped; it must still be a JSON array. Idempotent and reversible.
-- ============================================================================
alter table public.plans drop constraint if exists plans_highlights_array;

do $$ begin
  alter table public.plans add constraint plans_highlights_array
    check (jsonb_typeof(highlights) = 'array');
exception when duplicate_object then null; end $$;

-- ROLLBACK (manual; fails if any plan now holds more than 12 points):
-- alter table public.plans drop constraint plans_highlights_array;
-- alter table public.plans add constraint plans_highlights_array
--   check (jsonb_typeof(highlights) = 'array' and jsonb_array_length(highlights) <= 12);
