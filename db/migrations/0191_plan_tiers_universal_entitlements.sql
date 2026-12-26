-- ============================================================================
-- Arena OS — 0191 plan tiers + universal entitlements
--
-- ADDITIVE AND IDEMPOTENT. Nothing is dropped, renamed or rewritten; every
-- statement can be re-run. Rolling back is the block at the bottom of this file.
--
-- Two ideas, both read by lib/platform/entitlements.ts through the pure
-- resolver in lib/platform/features/resolve.ts:
--
--   1. TIERS. `plans.tier` places a plan on a ladder. A tenant on tier N is
--      entitled to its own plan's entitlements PLUS those of every plan with
--      a lower tier. NULL means "not on the ladder": the plan inherits nothing
--      and nothing inherits from it (the Grandfathered plan from 0086, retired
--      plans, one-off custom plans). The authorization code never mentions a
--      plan name — only this number.
--
--   2. UNIVERSAL entitlements. `universal_entitlements` lists module keys that
--      every tenant with a LIVE subscription receives, whatever its plan. It is
--      applied after the live-subscription and clock checks, so it can never
--      resurrect a cancelled, expired or lapsed account.
--
-- ── Existing behaviour is preserved ─────────────────────────────────────────
-- * Only ACTIVE plans get a tier (ranked by monthly price, then name). A
--   retired plan stays off the ladder, so what it grants is exactly what it
--   granted before this migration.
-- * The four module keys introduced alongside this migration (website,
--   messaging, memberships, roster) were un-gated until now. They are seeded
--   as UNIVERSAL so no existing business loses a page it could open yesterday.
--   (Migration 0192 then makes the rest of the sidebar selectable per plan.)
-- ============================================================================

-- ── 1. plan metadata + tier ─────────────────────────────────────────────────
alter table public.plans
  add column if not exists code        text,
  add column if not exists description text,
  add column if not exists tier        integer,
  add column if not exists trial_days  integer not null default 0,
  add column if not exists is_popular  boolean not null default false,
  add column if not exists sort_order  integer not null default 0;

do $$ begin
  alter table public.plans add constraint plans_tier_positive
    check (tier is null or tier >= 1);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.plans add constraint plans_trial_days_range
    check (trial_days between 0 and 365);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.plans add constraint plans_code_shape
    check (code is null or code ~ '^[a-z][a-z0-9_]{1,39}$');
exception when duplicate_object then null; end $$;

-- code: derived from the name for existing rows; the admin UI sets it on create.
update public.plans
   set code = left(
         regexp_replace(
           regexp_replace(lower(btrim(name)), '[^a-z0-9]+', '_', 'g'),
           '^_+|_+$', '', 'g'),
         40)
 where code is null
   and name ~ '[A-Za-z]';

-- Case-insensitive uniqueness is unnecessary (the shape check forces lowercase).
-- Partial, so a plan whose name had no letters (code stays null) cannot collide.
create unique index if not exists idx_plans_code
  on public.plans (code) where code is not null;

-- tier + sort_order backfill: ACTIVE plans only, once (tier is still null).
with ranked as (
  select id,
         row_number() over (order by monthly_price asc, lower(btrim(name)) asc) as rn
    from public.plans
   where active
     and tier is null
)
update public.plans p
   set tier = r.rn,
       sort_order = r.rn
  from ranked r
 where p.id = r.id
   -- never re-rank on a re-run: only touch a ladder that does not exist yet
   and not exists (select 1 from public.plans x where x.tier is not null);

-- The ladder read: "every plan at or below tier N".
create index if not exists idx_plans_tier on public.plans (tier) where tier is not null;

-- ── 2. universal entitlements ───────────────────────────────────────────────
-- One row per module key every live subscription receives. Boolean-only by
-- construction: a universal LIMIT would have no sensible merge rule, so limits
-- stay on plans. The key shape matches plan_entitlements.
create table if not exists public.universal_entitlements (
  key        text primary key
             check (key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'),
  created_at timestamptz not null default now()
);

alter table public.universal_entitlements enable row level security;

-- The catalogue is not tenant data: any signed-in context may read it, nobody
-- but the owner role may write it (arena_app holds SELECT only).
drop policy if exists universal_entitlements_select on public.universal_entitlements;
create policy universal_entitlements_select on public.universal_entitlements
  for select using (true);

grant select on public.universal_entitlements to arena_app;

insert into public.universal_entitlements (key) values
  ('module.website'),
  ('module.messaging'),
  ('module.memberships'),
  ('module.roster')
on conflict (key) do nothing;

-- ── ROLLBACK (manual; run only if this release is being reverted) ───────────
-- drop table if exists public.universal_entitlements;
-- drop index if exists public.idx_plans_tier;
-- drop index if exists public.idx_plans_code;
-- alter table public.plans
--   drop constraint if exists plans_tier_positive,
--   drop constraint if exists plans_trial_days_range,
--   drop constraint if exists plans_code_shape,
--   drop column if exists code, drop column if exists description,
--   drop column if exists tier, drop column if exists trial_days,
--   drop column if exists is_popular, drop column if exists sort_order;
