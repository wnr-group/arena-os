-- ============================================================================
-- Arena OS — 0192 selectable sidebar features + plan card highlights
--
-- ADDITIVE AND IDEMPOTENT. Follows 0191 (tiers + universal list).
--
-- 1. `plans.highlights`: the human-readable bullet points shown on a plan card
--    ("Live session timers & calendar"). Purely descriptive — what a plan
--    GRANTS is still decided only by plan_entitlements; nothing reads this
--    column to authorise anything.
-- 2. Every sidebar page is now a feature a plan can include. Existing businesses
--    keep everything they have today (below).
-- ============================================================================

alter table public.plans
  add column if not exists highlights jsonb not null default '[]'::jsonb;

do $$ begin
  alter table public.plans add constraint plans_highlights_array
    check (jsonb_typeof(highlights) = 'array' and jsonb_array_length(highlights) <= 12);
exception when duplicate_object then null; end $$;

-- ── 3. keep every business's current access ────────────────────────────────
-- Until now only 13 modules were gated; the rest of the sidebar (bookings,
-- customers, staff, menu …) was open to every plan. The plan editor now lets
-- the Super Admin choose those too, so each of them must start ON for every
-- plan that exists today, or this deploy would switch pages off.
--
-- They are written to the ENTRY tier and to every plan that is off the ladder
-- (Grandfathered, retired). Higher tiers receive them by inheritance, so the
-- Super Admin restricts the entry plan by un-ticking features on it, and does
-- not have to un-tick the same feature on every higher plan.
--
-- (website, messaging, memberships and roster are already universal from 0191.)
-- `do nothing` keeps any value an operator already set. module.reports is the
-- one exception: it was a RETIRED key (reports were open to every plan, and old
-- rows may hold a stale `false`), so those rows are corrected to true.
insert into public.plan_entitlements (plan_id, key, value)
select p.id, k.key, 'true'::jsonb
  from public.plans p
 cross join (values
   ('module.customers'), ('module.expenses'), ('module.bookings'), ('module.sessions'),
   ('module.resources'), ('module.checkin_scan'), ('module.staff'), ('module.attendance'),
   ('module.tasks'), ('module.performance'), ('module.menu'),
   ('module.kitchen'), ('module.incoming_orders'), ('module.take_order'),
   ('module.void_requests'), ('module.pricing_offers'), ('module.working_hours'),
   ('module.payments_setup')
 ) as k(key)
 where (p.tier is null
        or p.tier = (select min(tier) from public.plans where tier is not null))
   -- module.expenses was already gated: never grant it to a plan that has it off.
   and k.key <> 'module.expenses'
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, value)
select p.id, 'module.reports', 'true'::jsonb
  from public.plans p
 where (p.tier is null
        or p.tier = (select min(tier) from public.plans where tier is not null))
on conflict (plan_id, key) do update set value = 'true'::jsonb;


-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- alter table public.plans drop constraint if exists plans_highlights_array,
--   drop column if exists highlights;
-- (The feature rows above are ordinary plan_entitlements; removing a plan's
--  rows in the admin UI is the supported way to take a feature away.)
