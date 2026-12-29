-- ============================================================================
-- Arena OS — 0207 remove plan card points
--
-- The public pricing page is now a feature-by-plan comparison table (0206), so the
-- per-plan "card points" — the bullet sentences and the heading above them that
-- 0192/0193/0195 added — are no longer shown anywhere and have no editor.
--
-- DESTRUCTIVE, ON REQUEST: the text in plans.highlights and
-- plans.highlights_heading is deleted. Nothing authorises, prices or bills from
-- these columns (they were descriptive only), so no plan, entitlement or
-- subscription is affected. Take a backup first if the wording might be wanted
-- again; the rollback below restores the COLUMNS, not their contents.
--
-- DEPLOY ORDER: ship the application code that no longer selects these columns
-- BEFORE (or together with) this migration; code from before this change would
-- fail on a missing column.
--
-- Idempotent.
-- ============================================================================

alter table public.plans drop constraint if exists plans_highlights_array;
alter table public.plans drop column if exists highlights;
alter table public.plans drop column if exists highlights_heading;

-- ── ROLLBACK (manual — contents are not recoverable) ────────────────────────
-- alter table public.plans add column if not exists highlights jsonb not null default '[]'::jsonb;
-- alter table public.plans add column if not exists highlights_heading text;
