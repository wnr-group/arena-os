-- ============================================================================
-- Arena OS — 0204 Customer Management as three plan features
--
-- ADDITIVE AND IDEMPOTENT. Follows 0203.
--
-- `module.customers` was one switch for the directory, the full profile and (by
-- sitting in the same page) the loyalty history. It is now three independent
-- features:
--
--   customers.basic_list  the directory, search, quick-create, a basic profile
--   customers.crm         details, booking + wallet history, spending, notes, tags
--                         (needs customers.basic_list — the profile is reached
--                         through the directory)
--   customers.loyalty     the points programme: settings, earn/redeem, history
--
-- ── Nothing a business has today is taken away ─────────────────────────────
-- Every plan (and the universal list) that held `module.customers` receives all
-- three, on the same plan, so inheritance resolves exactly as before: a plan that
-- had Customers had the directory, the full profile and the loyalty history.
-- Loyalty also goes to any plan that held the loyalty-settings grant under either
-- of its earlier keys (`pricing.loyalty` from 0203, `module.pricing_offers` before
-- it). `do nothing` keeps any value an operator has already set.
--
-- No customer, note, wallet or loyalty row is read or written here. The legacy
-- rows are LEFT IN PLACE, unread, so rolling the application code back needs no
-- data restore.
-- ============================================================================

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, k.key, 'true'::jsonb
  from public.plan_entitlements pe
 cross join (values ('customers.basic_list'), ('customers.crm'), ('customers.loyalty')) as k(key)
 where pe.key = 'module.customers' and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, 'customers.loyalty', 'true'::jsonb
  from public.plan_entitlements pe
 where pe.key in ('pricing.loyalty', 'module.pricing_offers') and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

insert into public.universal_entitlements (key)
select k.key
  from public.universal_entitlements u
 cross join (values ('customers.basic_list'), ('customers.crm'), ('customers.loyalty')) as k(key)
 where u.key = 'module.customers'
on conflict (key) do nothing;

insert into public.universal_entitlements (key)
select 'customers.loyalty' from public.universal_entitlements
 where key in ('pricing.loyalty', 'module.pricing_offers')
on conflict (key) do nothing;

-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- delete from public.plan_entitlements where key like 'customers.%';
-- delete from public.universal_entitlements where key like 'customers.%';
