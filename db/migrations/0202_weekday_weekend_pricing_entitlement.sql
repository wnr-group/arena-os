-- ============================================================================
-- Arena OS — 0202 Weekday / weekend pricing as its own plan feature
--                 (`pricing.weekday_weekend`)
--
-- ADDITIVE AND IDEMPOTENT. Follows 0201.
--
-- Weekend rates (0095) were available to every plan. The feature is now
-- selectable per plan. Everything that has it today keeps it: it is written to
-- the ENTRY tier and to every off-ladder plan (Grandfathered, retired), and the
-- higher tiers inherit it — the same placement 0192 and 0200 used. A Super Admin
-- restricts it by un-ticking it on the entry plan.
--
-- Nothing is deleted: weekend rates and weekend days stay in
-- resource_types / business_profiles, and apply again whenever a plan has the
-- feature. `do nothing` keeps any value an operator already set.
-- ============================================================================

insert into public.plan_entitlements (plan_id, key, value)
select p.id, 'pricing.weekday_weekend', 'true'::jsonb
  from public.plans p
 where (p.tier is null
        or p.tier = (select min(tier) from public.plans where tier is not null))
on conflict (plan_id, key) do nothing;

-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- delete from public.plan_entitlements where key = 'pricing.weekday_weekend';
