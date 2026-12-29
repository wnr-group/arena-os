-- ============================================================================
-- Arena OS — 0205 Dashboard Overview widgets as plan features
--
-- ADDITIVE AND IDEMPOTENT. Follows 0204.
--
-- Every widget on the Overview is now its own feature (`dashboard.*`), so a plan
-- can show any combination. Nobody loses a widget they see today:
--
--   * Widgets that draw on a report need that report, and the plan editor and the
--     server enforce it. So each plan receives them exactly where it already holds
--     the report, which keeps the dependency satisfied and the effective set
--     unchanged through inheritance:
--       reports.revenue_bookings -> kpi_revenue, kpi_bookings, kpi_occupancy, trend,
--                                   revenue_split, peak_hours, top_resources
--       reports.profit_loss      -> kpi_net
--   * Operational widgets have no report behind them. They go to the ENTRY tier and
--     to every off-ladder plan (Grandfathered, retired) - the same placement 0192
--     used - and higher tiers inherit them.
--   * The universal list follows the same rules.
--
-- `do nothing` keeps any value an operator has already set.
-- ============================================================================

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, k.key, 'true'::jsonb
  from public.plan_entitlements pe
 cross join (values
   ('dashboard.kpi_revenue'), ('dashboard.kpi_bookings'), ('dashboard.kpi_occupancy'),
   ('dashboard.trend'), ('dashboard.revenue_split'), ('dashboard.peak_hours'),
   ('dashboard.top_resources')
 ) as k(key)
 where pe.key = 'reports.revenue_bookings' and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, value)
select pe.plan_id, 'dashboard.kpi_net', 'true'::jsonb
  from public.plan_entitlements pe
 where pe.key = 'reports.profit_loss' and pe.value = 'true'::jsonb
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, value)
select p.id, k.key, 'true'::jsonb
  from public.plans p
 cross join (values
   ('dashboard.kpi_today'), ('dashboard.attention'), ('dashboard.team_today'), ('dashboard.right_now')
 ) as k(key)
 where (p.tier is null
        or p.tier = (select min(tier) from public.plans where tier is not null))
on conflict (plan_id, key) do nothing;

insert into public.universal_entitlements (key)
select k.key
  from public.universal_entitlements u
 cross join (values
   ('dashboard.kpi_revenue'), ('dashboard.kpi_bookings'), ('dashboard.kpi_occupancy'),
   ('dashboard.trend'), ('dashboard.revenue_split'), ('dashboard.peak_hours'),
   ('dashboard.top_resources')
 ) as k(key)
 where u.key = 'reports.revenue_bookings'
on conflict (key) do nothing;

insert into public.universal_entitlements (key)
select 'dashboard.kpi_net' from public.universal_entitlements
 where key = 'reports.profit_loss'
on conflict (key) do nothing;

-- ROLLBACK (manual)
-- delete from public.plan_entitlements where key like 'dashboard.%';
-- delete from public.universal_entitlements where key like 'dashboard.%';
