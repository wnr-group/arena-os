-- ============================================================================
-- Arena OS — 0203 Pricing & Offers split into four plan features
--
-- ADDITIVE AND IDEMPOTENT. Follows 0202.
--
-- `module.pricing_offers` switched on Tax rates, Happy hours, Promo codes and
-- Loyalty together. Each is now its own feature: pricing.tax_rates,
-- pricing.happy_hours, pricing.promo_codes, pricing.loyalty.
--
-- Every plan (and the universal list) that held the old switch receives all four,
-- on the same plan, so inheritance resolves exactly as before and nobody loses
-- access. The legacy rows are left in place, unread, so rolling the application
-- code back needs no data restore. `do nothing` keeps any operator-set value.
-- ============================================================================

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, k.key, 'true'::jsonb
  from public.plan_entitlements pe
 cross join (values
   ('pricing.tax_rates'), ('pricing.happy_hours'), ('pricing.promo_codes'), ('pricing.loyalty')
 ) as k(key)
 where pe.key = 'module.pricing_offers' and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

insert into public.universal_entitlements (key)
select k.key
  from public.universal_entitlements u
 cross join (values
   ('pricing.tax_rates'), ('pricing.happy_hours'), ('pricing.promo_codes'), ('pricing.loyalty')
 ) as k(key)
 where u.key = 'module.pricing_offers'
on conflict (key) do nothing;

-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- delete from public.plan_entitlements
--  where key in ('pricing.tax_rates','pricing.happy_hours','pricing.promo_codes','pricing.loyalty');
-- delete from public.universal_entitlements
--  where key in ('pricing.tax_rates','pricing.happy_hours','pricing.promo_codes','pricing.loyalty');
