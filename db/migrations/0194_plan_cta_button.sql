-- ============================================================================
-- Arena OS — 0194 plan card action button
--
-- The button on a plan's pricing card ("Start 14-Day Free Trial", "Book a
-- 15-Min Demo"). Descriptive/navigational only: nothing reads these columns to
-- authorise or price anything. NULL label = no button. NULL url = the default
-- (the signup page with this plan pre-selected). Idempotent and reversible.
-- ============================================================================
alter table public.plans
  add column if not exists cta_label text,
  add column if not exists cta_url   text;

do $$ begin
  alter table public.plans add constraint plans_cta_label_len
    check (cta_label is null or (length(btrim(cta_label)) between 1 and 40));
exception when duplicate_object then null; end $$;

-- A site path, an http(s) link, mailto: or tel: — never javascript: or data:.
do $$ begin
  alter table public.plans add constraint plans_cta_url_shape
    check (cta_url is null or cta_url ~ '^(/($|[^/[:space:]]\S*)|https?://\S+|mailto:\S+|tel:\S+)$');
exception when duplicate_object then null; end $$;

-- ROLLBACK (manual):
-- alter table public.plans drop constraint if exists plans_cta_label_len,
--   drop constraint if exists plans_cta_url_shape,
--   drop column if exists cta_label, drop column if exists cta_url;
