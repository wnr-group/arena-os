-- ============================================================================
-- Arena OS — 0201 one entitlement per report, and Other income apart from Expenses
--
-- ADDITIVE AND IDEMPOTENT. Follows 0200.
--
-- 1. `module.reports` was one switch for every report. Each report is now its
--    own feature: reports.revenue_bookings, .food_memberships, .restaurant,
--    .profit_loss, .employees, .payroll_cost, .events (lib/reports/catalogue.ts).
-- 2. `module.expenses` covered both the Expenses and the Other income ledgers.
--    Other income is now `module.other_income`.
--
-- ── Nothing a business has today is taken away ─────────────────────────────
-- Every plan that held the old switch receives the matching new keys, written
-- onto that same plan, so inheritance (tiers, universal list) resolves exactly
-- as before:
--   module.reports  = true  → the six reports that were open to it
--   module.events   = true  → reports.events (the Events report also needed the
--                             Events module; that dependency is preserved)
--   module.expenses = true  → module.other_income
-- `do nothing` keeps any value an operator has already set.
--
-- The legacy `module.reports` rows are LEFT IN PLACE: nothing reads them any
-- more, and keeping them lets a rollback of the application code work without
-- a data restore.
-- ============================================================================

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, k.key, 'true'::jsonb
  from public.plan_entitlements pe
 cross join (values
   ('reports.revenue_bookings'), ('reports.food_memberships'), ('reports.restaurant'),
   ('reports.profit_loss'), ('reports.employees'), ('reports.payroll_cost')
 ) as k(key)
 where pe.key = 'module.reports' and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, 'reports.events', 'true'::jsonb
  from public.plan_entitlements pe
 where pe.key = 'module.events' and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, 'module.other_income', 'true'::jsonb
  from public.plan_entitlements pe
 where pe.key = 'module.expenses' and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

-- The universal list (0191) is keyed the same way.
insert into public.universal_entitlements (key)
select k.key
  from public.universal_entitlements u
 cross join (values
   ('reports.revenue_bookings'), ('reports.food_memberships'), ('reports.restaurant'),
   ('reports.profit_loss'), ('reports.employees'), ('reports.payroll_cost')
 ) as k(key)
 where u.key = 'module.reports'
on conflict (key) do nothing;

insert into public.universal_entitlements (key)
select 'reports.events' from public.universal_entitlements
 where key = 'module.events'
on conflict (key) do nothing;

insert into public.universal_entitlements (key)
select 'module.other_income' from public.universal_entitlements
 where key = 'module.expenses'
on conflict (key) do nothing;

-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- delete from public.plan_entitlements
--  where key like 'reports.%' or key = 'module.other_income';
-- delete from public.universal_entitlements
--  where key like 'reports.%' or key = 'module.other_income';
