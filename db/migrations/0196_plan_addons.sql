-- ============================================================================
-- Arena OS — 0196 optional add-on packs shown under the pricing cards
--
-- "Optional Modular Add-Ons": packs a business can add to a lower plan, with the
-- plans that already bundle each one for free. DISPLAY ONLY — nothing reads
-- these tables to authorise or price anything; access still comes from a plan's
-- entitlements. A Super Admin manages them at /admin/plans/addons.
--
--   plan_addons            one row per pack (name, what's included, price)
--   plan_addon_inclusions  which plans bundle a pack at no extra cost
--
-- Public (anonymous) readers see ACTIVE packs only. Writes are owner-role only.
-- Idempotent and reversible.
-- ============================================================================
create table if not exists public.plan_addons (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(btrim(name)) between 1 and 60),
  description   text check (description is null or length(btrim(description)) between 1 and 240),
  monthly_price numeric(10,2) not null default 0 check (monthly_price >= 0),
  currency      text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  active        boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.plan_addon_inclusions (
  addon_id uuid not null references public.plan_addons(id) on delete cascade,
  plan_id  uuid not null references public.plans(id) on delete cascade,
  primary key (addon_id, plan_id)
);

create index if not exists idx_plan_addons_sort on public.plan_addons (sort_order, name);
create index if not exists idx_plan_addon_inclusions_plan on public.plan_addon_inclusions (plan_id);

alter table public.plan_addons enable row level security;
alter table public.plan_addon_inclusions enable row level security;

-- Catalogue data, not tenant data: a retired pack is invisible to everyone but
-- the owner role, and an inclusion is visible exactly when its pack is.
drop policy if exists plan_addons_select_active on public.plan_addons;
create policy plan_addons_select_active on public.plan_addons
  for select using (active);

drop policy if exists plan_addon_inclusions_select on public.plan_addon_inclusions;
create policy plan_addon_inclusions_select on public.plan_addon_inclusions
  for select using (exists (select 1 from public.plan_addons a where a.id = addon_id and a.active));

grant select on public.plan_addons to arena_app;
grant select on public.plan_addon_inclusions to arena_app;

-- Starter content, only on a fresh install. Inclusions attach to whichever of
-- "Growth" / "Pro" exist, so a catalogue with other plan names simply starts
-- with packs that no plan bundles.
do $$
declare
  kitchen uuid; employee uuid; finance uuid; website uuid; upi uuid;
begin
  if exists (select 1 from public.plan_addons) then return; end if;

  insert into public.plan_addons (name, description, monthly_price, sort_order) values
    ('Kitchen Pro Pack',          'Auto-Accept Online Orders + Kitchen Inventory & Stock Alerts', 299, 1) returning id into kitchen;
  insert into public.plan_addons (name, description, monthly_price, sort_order) values
    ('Employee Pro Pack',         'Role-Based Permissions + Payroll Management', 149, 2) returning id into employee;
  insert into public.plan_addons (name, description, monthly_price, sort_order) values
    ('Finance & Reports Pro Pack','Other Income Tracking + Separate Booking, Kitchen & P&L Reports', 299, 3) returning id into finance;
  insert into public.plan_addons (name, description, monthly_price, sort_order) values
    ('Website & Engagement Pack', 'Website Builder + Google Reviews Tab + Customer Engagement Tab', 299, 4) returning id into website;
  insert into public.plan_addons (name, description, monthly_price, sort_order) values
    ('Online UPI Bookings Pack',  'Website & Engagement + Direct Slot Bookings & 0%-Fee UPI Advance', 499, 5) returning id into upi;

  insert into public.plan_addon_inclusions (addon_id, plan_id)
  select a.id, p.id
  from (values (kitchen), (employee), (website), (upi)) as a(id)
  cross join public.plans p
  where lower(p.name) in ('growth', 'pro')
  on conflict do nothing;

  insert into public.plan_addon_inclusions (addon_id, plan_id)
  select finance, p.id from public.plans p where lower(p.name) = 'pro'
  on conflict do nothing;
end $$;

-- ROLLBACK (manual):
-- drop table if exists public.plan_addon_inclusions;
-- drop table if exists public.plan_addons;
