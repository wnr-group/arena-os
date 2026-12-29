-- ============================================================================
-- Arena OS — 0199 persisted onboarding, the 10-minute demo clock, auth handoff
--
--   onboarding_progress  one row per user: the business details they have saved on
--                        the way to a workspace, and the workspace once it exists.
--                        Step 1 (the account) is the users row itself; the business
--                        step is `business_completed_at`; the workspace step is
--                        `tenant_id`. UNIQUE(tenant_id) and the PRIMARY KEY on
--                        user_id are what make workspace creation idempotent: a
--                        user can own at most one onboarding workspace, and a
--                        workspace belongs to at most one onboarding row.
--
--   workspace_demos      the demo clock. One row per demo workspace, written ONCE by
--                        the server inside the workspace-creation transaction with
--                        expires_at computed from the DATABASE clock. A trigger
--                        refuses to move started_at/expires_at afterwards, so no
--                        code path — refresh, re-login, another browser — can restart
--                        the countdown. Demo expiry is deliberately separate from
--                        subscription status (tenant_subscriptions); `converted_at`
--                        only records that the workspace has since been paid for.
--
--   auth_handoffs        single-use, hashed, ~60-second tokens that carry a signed-in
--                        user from the root domain to their workspace subdomain. The
--                        session cookie is host-only and is NOT widened; the
--                        subdomain exchanges the token for its own session.
--
-- Tenancy: onboarding_progress and auth_handoffs are identity infrastructure like
-- users/sessions — RLS ON, no policy and no grant to arena_app (owner connection
-- only). workspace_demos is read by the tenant's own members (the dashboard shows
-- the countdown) and written by nobody but the owner connection.
--
-- Idempotent. ROLLBACK at the bottom.
-- ============================================================================

-- ── onboarding_progress ─────────────────────────────────────────────────────
create table if not exists public.onboarding_progress (
  user_id               uuid primary key references public.users(id) on delete cascade,
  business_name         text check (business_name is null or length(btrim(business_name)) between 1 and 120),
  industry              public.tenant_industry,
  contact_phone         text check (contact_phone is null or contact_phone ~ '^\+[0-9]{8,15}$'),
  city                  text check (city is null or length(btrim(city)) between 1 and 80),
  address               text check (address is null or length(address) <= 300),
  slug                  text check (slug is null or length(slug) between 3 and 63),
  business_completed_at timestamptz,
  tenant_id             uuid unique references public.tenants(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  -- "Business step done" can only be stamped on a row that really has every required field.
  constraint onboarding_business_complete_chk check (
    business_completed_at is null
    or (business_name is not null and industry is not null and contact_phone is not null
        and city is not null and slug is not null)
  )
);

alter table public.onboarding_progress enable row level security;
-- Deliberately no policy and no grant to arena_app: identity infrastructure, owner connection only.

-- ── workspace_demos ─────────────────────────────────────────────────────────
create table if not exists public.workspace_demos (
  tenant_id        uuid primary key references public.tenants(id) on delete cascade,
  started_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  duration_seconds integer not null check (duration_seconds between 60 and 86400),
  -- Set once a payment-confirmed subscription has covered this workspace. Never cleared.
  converted_at     timestamptz,
  created_at       timestamptz not null default now(),
  constraint workspace_demos_window_chk check (expires_at > started_at)
);

-- The clock can never be moved after the row is written: that is what "a refresh, a
-- re-login or another browser can never restart the countdown" rests on.
create or replace function public.workspace_demos_immutable_clock() returns trigger
language plpgsql as $$
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.started_at is distinct from old.started_at
     or new.expires_at is distinct from old.expires_at
     or new.duration_seconds is distinct from old.duration_seconds then
    raise exception 'workspace_demos: the demo clock is immutable';
  end if;
  return new;
end $$;

drop trigger if exists workspace_demos_immutable_clock on public.workspace_demos;
create trigger workspace_demos_immutable_clock
  before update on public.workspace_demos
  for each row execute function public.workspace_demos_immutable_clock();

alter table public.workspace_demos enable row level security;
drop policy if exists workspace_demos_select on public.workspace_demos;
create policy workspace_demos_select on public.workspace_demos
  for select using (tenant_id in (select public.auth_tenant_ids()));
grant select on public.workspace_demos to arena_app;

-- ── auth_handoffs ───────────────────────────────────────────────────────────
create table if not exists public.auth_handoffs (
  token_hash text primary key,
  user_id    uuid not null references public.users(id) on delete cascade,
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_auth_handoffs_expires on public.auth_handoffs(expires_at);

alter table public.auth_handoffs enable row level security;
-- Owner connection only, like sessions.

-- ROLLBACK (manual):
-- drop table if exists public.auth_handoffs;
-- drop trigger if exists workspace_demos_immutable_clock on public.workspace_demos;
-- drop function if exists public.workspace_demos_immutable_clock();
-- drop table if exists public.workspace_demos;
-- drop table if exists public.onboarding_progress;
