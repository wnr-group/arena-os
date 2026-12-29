-- ============================================================================
-- Arena OS — 0210 plan line-up: Lite, Starter, Growth, Pro
--
-- The catalogue becomes exactly four plans on the ladder:
--   tier 1 Lite  ·  tier 2 Starter  ·  tier 3 Growth  ·  tier 4 Pro
-- Every other plan (Enterprise, Grandfathered, anything an operator added) is
-- removed: deleted when nothing references it, otherwise retired (active = false)
-- and, if it was on the ladder, parked ABOVE Pro (off-ladder plans stay off it), so a business still subscribed to it keeps
-- exactly what it has. Nobody loses access in this migration.
--
-- Starter and Pro keep the entitlements they hold today. Lite and Growth are new
-- and are given what the seed catalogue (lib/platform/plans/defaults.ts) gives
-- them; Growth sits between Starter and Pro. Prices are starting points the
-- Super Admin edits at /admin/plans. Lite and Growth have no Razorpay plan
-- linked yet, so they cannot be subscribed to until they are linked.
--
-- Idempotent: inserts are `where not exists` / `do nothing`, retirement and
-- tiering are set-based. Reversible: re-tier and re-activate the retired rows.
-- ============================================================================

-- 0. Keep what Starter and above inherit. Plans on the ladder BELOW Starter that
--    are not part of the new line-up are about to go; whatever they granted is
--    copied onto Starter (modules only - limits are left alone), which everything
--    above it inherits, so no business loses a feature. 'do nothing' keeps any
--    value already set. A no-op on a fresh install.
insert into public.plan_entitlements (plan_id, key, value)
select st.id, e.key, 'true'::jsonb
  from public.plans st
  join public.plans lo on lo.tier is not null and lo.tier < st.tier
                      and lower(btrim(lo.name)) not in ('lite', 'starter', 'growth', 'pro')
  join public.plan_entitlements e on e.plan_id = lo.id and e.value = 'true'::jsonb
                                 and e.key not like 'max_%'
 where lower(btrim(st.name)) = 'starter' and st.tier is not null
on conflict (plan_id, key) do nothing;

-- 1. The two new plans (Starter and Pro already exist).
insert into public.plans (name, code, monthly_price, annual_price, tier, sort_order, active)
select v.name, v.code, v.monthly, v.annual, v.tier, v.tier, true
  from (values
    ('Lite',   'lite',   999.00, 9990.00, 1),
    ('Growth', 'growth', 4999.00, 49990.00, 3)
  ) as v(name, code, monthly, annual, tier)
 where not exists (select 1 from public.plans p where lower(btrim(p.name)) = lower(v.name));

-- 2. Place the four on the ladder and make sure they are live.
update public.plans p
   set tier = v.tier, sort_order = v.tier, active = true,
       code = coalesce(p.code, v.code), updated_at = now()
  from (values ('lite', 1), ('starter', 2), ('growth', 3), ('pro', 4)) as v(code, tier)
 where lower(btrim(p.name)) = v.code;

-- 3. Everything else: delete if unreferenced, else retire and park above Pro.
delete from public.plans p
 where lower(btrim(p.name)) not in ('lite', 'starter', 'growth', 'pro')
   and not exists (select 1 from public.tenant_subscriptions s where s.plan_id = p.id)
   and not exists (select 1 from public.platform_invoices i where i.plan_id = p.id);

update public.plans
   set active = false, tier = case when tier is null then null else 5 end, updated_at = now()
 where lower(btrim(name)) not in ('lite', 'starter', 'growth', 'pro');

-- 4. Entitlements for the new plans. `do nothing` keeps anything already set.
insert into public.plan_entitlements (plan_id, key, value)
select p.id, e.key, e.value::jsonb
  from public.plans p
  join (values
    ('lite', 'max_branches', '1'), ('lite', 'max_staff', '2'), ('lite', 'max_resources', '5'),
    ('growth', 'max_branches', '3'), ('growth', 'max_staff', '25'), ('growth', 'max_resources', '40')
  ) as e(code, key, value) on e.code = lower(btrim(p.name))
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, value)
select p.id, m.key, 'true'::jsonb
  from public.plans p
  join (values
    ('lite', 'module.bookings'), ('lite', 'module.sessions'), ('lite', 'module.resources'),
    ('lite', 'module.checkin_scan'), ('lite', 'customers.basic_list'), ('lite', 'module.working_hours'),
    ('lite', 'module.payments_setup'), ('lite', 'pricing.tax_rates'), ('lite', 'reports.revenue_bookings'),
    ('lite', 'dashboard.kpi_today'), ('lite', 'dashboard.attention'), ('lite', 'dashboard.right_now'),
    ('lite', 'dashboard.kpi_revenue'), ('lite', 'dashboard.kpi_bookings'), ('lite', 'dashboard.kpi_occupancy'),
    ('growth', 'module.payroll'), ('growth', 'module.expenses'), ('growth', 'module.other_income'),
    ('growth', 'reports.profit_loss'), ('growth', 'reports.payroll_cost'), ('growth', 'module.kitchen_display'),
    ('growth', 'module.printing'), ('growth', 'module.table_reservations'), ('growth', 'module.floor_sections'),
    ('growth', 'module.waitlist'), ('growth', 'module.takeaway_delivery'),
    ('growth', 'dashboard.trend'), ('growth', 'dashboard.revenue_split'), ('growth', 'dashboard.kpi_net')
  ) as m(code, key) on m.code = lower(btrim(p.name))
on conflict (plan_id, key) do nothing;
