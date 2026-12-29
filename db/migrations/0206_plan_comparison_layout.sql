-- ============================================================================
-- Arena OS — 0206 how the public pricing comparison is organised
--
-- The landing page shows one comparison table: plans across the top, feature
-- categories as expandable headings, features as rows with a tick per plan.
-- These tables hold only the PRESENTATION of that table:
--
--   plan_display_groups   a category heading (its title, order, visibility)
--   plan_display_items    a feature row under it: which registry feature key it
--                         shows, an optional display label, order, visibility
--
-- DISPLAY ONLY. Nothing reads these tables to authorise, price or bill anything.
-- A row points at an entitlement key by name (`feature_key`); it never creates,
-- renames or changes one, and whether a plan gets a tick is decided only by that
-- plan's real, resolved entitlements. Renaming a heading or a label changes the
-- words on the page and nothing else.
--
-- With no rows at all the page uses a layout derived from the feature registry
-- (see lib/platform/plans/comparison-layout.ts), so there is nothing to seed and
-- the page is correct before anyone configures it.
--
-- Public (anonymous) readers see ACTIVE rows only. Writes are owner-role only.
-- Idempotent and reversible (drop the two tables).
-- ============================================================================

create table if not exists public.plan_display_groups (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(btrim(title)) between 1 and 60),
  active     boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.plan_display_items (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.plan_display_groups(id) on delete cascade,
  -- The entitlement key being displayed. Same shape as plan_entitlements.key; NOT a
  -- foreign key, on purpose: the catalogue of keys lives in code, and a key that is
  -- retired later must not make this table unwritable.
  feature_key text not null check (feature_key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'),
  -- Null = show the feature's own name.
  label       text check (label is null or length(btrim(label)) between 1 and 80),
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- A feature appears once on the page.
create unique index if not exists idx_plan_display_items_feature on public.plan_display_items (feature_key);
create index if not exists idx_plan_display_items_group on public.plan_display_items (group_id, sort_order);
create index if not exists idx_plan_display_groups_sort on public.plan_display_groups (sort_order, title);

alter table public.plan_display_groups enable row level security;
alter table public.plan_display_items enable row level security;

-- Catalogue presentation, not tenant data: hidden rows are invisible to everyone
-- but the owner role, and an item is visible exactly when it and its group are.
drop policy if exists plan_display_groups_select_active on public.plan_display_groups;
create policy plan_display_groups_select_active on public.plan_display_groups
  for select using (active);

drop policy if exists plan_display_items_select_active on public.plan_display_items;
create policy plan_display_items_select_active on public.plan_display_items
  for select using (
    active and exists (select 1 from public.plan_display_groups g where g.id = group_id and g.active)
  );

grant select on public.plan_display_groups to arena_app;
grant select on public.plan_display_items to arena_app;

-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- drop table if exists public.plan_display_items;
-- drop table if exists public.plan_display_groups;
