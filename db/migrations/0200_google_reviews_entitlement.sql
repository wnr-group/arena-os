-- ============================================================================
-- Arena OS — 0200 Google Reviews as its own plan feature (`module.google_reviews`)
--
-- ADDITIVE AND IDEMPOTENT. Follows 0192 (selectable sidebar features).
--
-- The Google Business Profile review sync (connect, sync, public homepage
-- section) used to be open to every plan. It is now a separate feature key, so a
-- Super Admin can sell it independently. Starter and above get it: written to the
-- ENTRY tier and to every off-ladder plan (Grandfathered, retired), and every
-- higher tier inherits it — exactly how 0192 handled the sidebar pages. Nothing
-- changes for any existing business until the Super Admin un-ticks it.
--
-- `do nothing` keeps any value an operator already set for this key.
-- ============================================================================

insert into public.plan_entitlements (plan_id, key, value)
select p.id, 'module.google_reviews', 'true'::jsonb
  from public.plans p
 where (p.tier is null
        or p.tier = (select min(tier) from public.plans where tier is not null))
on conflict (plan_id, key) do nothing;

-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- delete from public.plan_entitlements where key = 'module.google_reviews';
