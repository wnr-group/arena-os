-- ============================================================================
-- Arena OS — 0186 Messaging: switches, append-only credit ledger, message log
-- (M42 / ticket 1)
--
-- Booking confirmations / cancellations will be sent over WhatsApp (1 credit)
-- or SMS (2 credits). Credits are prepaid, topped up by hand by the platform
-- admin, and spent one message at a time. This migration is only the ground
-- everything else stands on: three tables and the functions that move credits.
-- Purely additive — no existing table, column or row is touched.
--
-- ── Who may write what ──────────────────────────────────────────────────────
--   A business may READ its own settings, balance, ledger and log (owner and
--   manager). The ONLY thing it may write is its own on/off switch and
--   low-balance threshold. Credits and `platform_enabled` are written solely on
--   the owner connection:
--     * messaging_settings: arena_app holds SELECT plus a COLUMN-level UPDATE on
--       (owner_enabled, low_balance_threshold). No INSERT, no DELETE, and no
--       privilege at all on credit_balance / platform_enabled.
--     * ledger + log: SELECT only.
--     * messaging_reserve / _release / _credit: EXECUTE revoked from PUBLIC, so
--       arena_app cannot call them even directly.
--
-- ── Why a new message_log rather than extending public.notifications ────────
--   notifications (0061) is an order-ready outbox: keyed by order_id, its
--   channel enum only has 'sms', and it has no event, no credit and no
--   idempotency notion. Bending it to booking + event + channel with a unique
--   key would change the meaning of rows other code writes. A separate table
--   keeps the money-adjacent log strict and leaves notifications unchanged.
--
-- ── Balance model ───────────────────────────────────────────────────────────
--   messaging_settings.credit_balance is the live balance (CHECK >= 0: it can
--   never go negative, whatever the code does). The ledger is the append-only
--   history; every row records the balance it left behind. Every function takes
--   the settings row lock (SELECT ... FOR UPDATE) before reading the balance, so
--   concurrent callers for one business are serialised and the guard is exact.
-- ============================================================================

-- ── 1. per-business switches + live balance ─────────────────────────────────
create table if not exists public.messaging_settings (
  tenant_id             uuid primary key references public.tenants(id) on delete cascade,
  -- Set only by the platform admin. Off until Arena OS turns it on.
  platform_enabled      boolean not null default false,
  -- The business's own switch. Sending needs BOTH switches on.
  owner_enabled         boolean not null default false,
  low_balance_threshold integer not null default 100 check (low_balance_threshold >= 0),
  credit_balance        integer not null default 0 check (credit_balance >= 0),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

drop trigger if exists trg_messaging_settings_updated on public.messaging_settings;
create trigger trg_messaging_settings_updated before update on public.messaging_settings
  for each row execute function public.set_updated_at();

-- One row per business, always: backfill existing tenants and add one for every
-- new tenant. SECURITY DEFINER so it works whichever role inserts the tenant.
insert into public.messaging_settings (tenant_id)
select id from public.tenants
on conflict (tenant_id) do nothing;

create or replace function public.messaging_settings_seed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.messaging_settings (tenant_id) values (new.id)
  on conflict (tenant_id) do nothing;
  return new;
end $$;
revoke all on function public.messaging_settings_seed() from public;

drop trigger if exists trg_tenants_messaging_settings on public.tenants;
create trigger trg_tenants_messaging_settings after insert on public.tenants
  for each row execute function public.messaging_settings_seed();

alter table public.messaging_settings enable row level security;

drop policy if exists messaging_settings_select on public.messaging_settings;
create policy messaging_settings_select on public.messaging_settings
  for select using (public.auth_is_manager(tenant_id));

-- Row-level half of the owner's switch; the column grant below is the other half.
drop policy if exists messaging_settings_update on public.messaging_settings;
create policy messaging_settings_update on public.messaging_settings
  for update using (public.auth_is_manager(tenant_id))
             with check (public.auth_is_manager(tenant_id));

revoke all on public.messaging_settings from arena_app;
grant select on public.messaging_settings to arena_app;
grant update (owner_enabled, low_balance_threshold) on public.messaging_settings to arena_app;

-- ── 2. message log ──────────────────────────────────────────────────────────
-- Declared before the ledger, which points at it.
create table if not exists public.message_log (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  -- set null: the log (and what was charged for it) outlives a deleted booking.
  booking_id          uuid references public.bookings(id) on delete set null,
  event               text not null check (event in ('confirmed', 'cancelled')),
  channel             text not null check (channel in ('whatsapp', 'sms')),
  status              text not null default 'queued'
                        check (status in ('queued', 'sent', 'delivered', 'failed', 'skipped')),
  skip_reason         text,
  credits_charged     integer not null default 0 check (credits_charged >= 0),
  recipient_phone     text,
  provider_message_id text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint message_log_reason_shape
    check (skip_reason is null or status in ('skipped', 'failed'))
);

-- THE idempotency key: one message per booking + event + channel. A retry hits
-- this index (INSERT ... ON CONFLICT) instead of creating a second row, and the
-- ledger's one-reserve-per-message index below stops it being charged twice.
create unique index if not exists uq_message_log_once
  on public.message_log (booking_id, event, channel)
  where booking_id is not null;
create index if not exists idx_message_log_tenant
  on public.message_log (tenant_id, created_at desc);

drop trigger if exists trg_message_log_updated on public.message_log;
create trigger trg_message_log_updated before update on public.message_log
  for each row execute function public.set_updated_at();

alter table public.message_log enable row level security;

drop policy if exists message_log_select on public.message_log;
create policy message_log_select on public.message_log
  for select using (public.auth_is_manager(tenant_id));

revoke all on public.message_log from arena_app;
grant select on public.message_log to arena_app;

-- ── 3. append-only credit ledger ────────────────────────────────────────────
-- `credits` is signed: top_up +, reserve -, release +, adjustment either way.
create table if not exists public.messaging_credit_ledger (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  kind            text not null check (kind in ('top_up', 'adjustment', 'reserve', 'release')),
  credits         integer not null check (credits <> 0),
  -- Top-ups only: the rupees the business paid for these credits.
  rupees_received numeric(12, 2) check (rupees_received is null or rupees_received >= 0),
  -- The balance this row left behind. A balance can never be negative.
  balance_after   integer not null check (balance_after >= 0),
  -- No FK: a ledger row must survive the person leaving. The email is a snapshot.
  actor_kind      text not null check (actor_kind in ('platform_admin', 'system')),
  actor_user_id   uuid,
  actor_email     text,
  note            text,
  -- reserve → the message it pays for.
  message_log_id  uuid references public.message_log(id),
  -- release → the reserve it gives back.
  reverses_id     uuid references public.messaging_credit_ledger(id),
  -- Top-ups / adjustments: a double-submitted form carries the same key.
  idempotency_key text,
  created_at      timestamptz not null default now(),

  constraint ledger_sign check (
    (kind = 'top_up'   and credits > 0) or
    (kind = 'reserve'  and credits < 0) or
    (kind = 'release'  and credits > 0) or
    (kind = 'adjustment')
  ),
  constraint ledger_rupees_only_top_up check (
    (kind = 'top_up' and rupees_received is not null) or
    (kind <> 'top_up' and rupees_received is null)
  ),
  constraint ledger_reserve_has_message check (kind <> 'reserve' or message_log_id is not null),
  constraint ledger_release_has_reserve check ((kind = 'release') = (reverses_id is not null)),
  constraint ledger_adjustment_needs_note check (
    kind <> 'adjustment' or (note is not null and btrim(note) <> '')
  ),
  constraint ledger_admin_has_actor check (
    actor_kind = 'system' or actor_user_id is not null
  )
);

-- A message is paid for once; a reserve is given back once.
create unique index if not exists uq_ledger_one_reserve_per_message
  on public.messaging_credit_ledger (message_log_id) where kind = 'reserve';
create unique index if not exists uq_ledger_one_release_per_reserve
  on public.messaging_credit_ledger (reverses_id) where reverses_id is not null;
create unique index if not exists uq_ledger_idempotency
  on public.messaging_credit_ledger (tenant_id, idempotency_key) where idempotency_key is not null;
create index if not exists idx_ledger_tenant
  on public.messaging_credit_ledger (tenant_id, created_at desc);

-- Append-only, enforced rather than promised: not even the owner role can edit
-- a row. (Deletion is closed by grants — only the owner connection holds DELETE,
-- and the tenant cascade must still be able to run.)
create or replace function public.messaging_ledger_no_update()
returns trigger language plpgsql as $$
begin
  raise exception 'messaging_credit_ledger is append-only' using errcode = '55000';
end $$;

drop trigger if exists trg_messaging_ledger_no_update on public.messaging_credit_ledger;
create trigger trg_messaging_ledger_no_update before update on public.messaging_credit_ledger
  for each row execute function public.messaging_ledger_no_update();

alter table public.messaging_credit_ledger enable row level security;

drop policy if exists messaging_ledger_select on public.messaging_credit_ledger;
create policy messaging_ledger_select on public.messaging_credit_ledger
  for select using (public.auth_is_manager(tenant_id));

revoke all on public.messaging_credit_ledger from arena_app;
grant select on public.messaging_credit_ledger to arena_app;

-- ── 4. core functions ───────────────────────────────────────────────────────

-- balance — readable by the business through RLS (invoker rights).
create or replace function public.messaging_balance(p_tenant uuid)
returns integer
language sql
stable
as $$
  select coalesce(
    (select credit_balance from public.messaging_settings where tenant_id = p_tenant), 0);
$$;
grant execute on function public.messaging_balance(uuid) to arena_app;

-- reserve — take `p_credits` for one message. Never throws for "can't afford it":
-- returns r_ok = false with a reason ('disabled' | 'insufficient' | 'no_settings'),
-- so a skipped message can be logged with that reason. Idempotent per message:
-- reserving the same message again returns the original reserve, charging nothing.
create or replace function public.messaging_reserve(p_tenant uuid, p_message uuid, p_credits integer)
returns table (r_ok boolean, r_reason text, r_ledger_id uuid, r_balance integer)
language plpgsql
as $$
declare
  s record;
  existing uuid;
  new_balance integer;
  lid uuid;
begin
  if p_credits is null or p_credits <= 0 then
    raise exception 'credits to reserve must be positive';
  end if;

  -- The lock that makes the balance guard exact under concurrency.
  select * into s from public.messaging_settings where tenant_id = p_tenant for update;
  if not found then
    return query select false, 'no_settings'::text, null::uuid, 0;
    return;
  end if;

  if not exists (select 1 from public.message_log where id = p_message and tenant_id = p_tenant) then
    raise exception 'message % does not belong to this business', p_message;
  end if;

  select l.id into existing from public.messaging_credit_ledger l
   where l.message_log_id = p_message and l.kind = 'reserve';
  if found then
    return query select true, 'already_reserved'::text, existing, s.credit_balance;
    return;
  end if;

  -- Disabling takes effect on the very next reserve.
  if not (s.platform_enabled and s.owner_enabled) then
    return query select false, 'disabled'::text, null::uuid, s.credit_balance;
    return;
  end if;

  if s.credit_balance < p_credits then
    return query select false, 'insufficient'::text, null::uuid, s.credit_balance;
    return;
  end if;

  new_balance := s.credit_balance - p_credits;
  update public.messaging_settings set credit_balance = new_balance where tenant_id = p_tenant;
  insert into public.messaging_credit_ledger
    (tenant_id, kind, credits, balance_after, actor_kind, message_log_id)
  values (p_tenant, 'reserve', -p_credits, new_balance, 'system', p_message)
  returning id into lid;

  return query select true, 'reserved'::text, lid, new_balance;
end $$;

-- release — give a reserve back (the message was skipped or failed). Releasing
-- the same reserve twice returns the credits once: the second call finds the
-- first release and reports r_released = false.
create or replace function public.messaging_release(p_reserve uuid, p_note text default null)
returns table (r_released boolean, r_credits integer, r_balance integer)
language plpgsql
as $$
declare
  r record;
  s record;
  new_balance integer;
begin
  select l.tenant_id, l.kind, l.credits into r
    from public.messaging_credit_ledger l where l.id = p_reserve;
  if not found or r.kind <> 'reserve' then
    raise exception 'ledger row % is not a reserve', p_reserve;
  end if;

  select * into s from public.messaging_settings where tenant_id = r.tenant_id for update;

  if exists (select 1 from public.messaging_credit_ledger l where l.reverses_id = p_reserve) then
    return query select false, 0, s.credit_balance;
    return;
  end if;

  new_balance := s.credit_balance - r.credits;   -- r.credits is negative
  update public.messaging_settings set credit_balance = new_balance where tenant_id = r.tenant_id;
  insert into public.messaging_credit_ledger
    (tenant_id, kind, credits, balance_after, actor_kind, reverses_id, note)
  values (r.tenant_id, 'release', -r.credits, new_balance, 'system', p_reserve, p_note);

  return query select true, -r.credits, new_balance;
end $$;

-- credit — the platform admin's two hand-operated moves: a top-up (credits > 0,
-- with the rupees received) and a manual adjustment (either sign, note
-- required). A correction that would take the balance below zero is refused
-- (r_reason = 'below_zero'); a repeated idempotency key is a replay and changes
-- nothing (r_replayed = true).
create or replace function public.messaging_credit(
  p_tenant uuid,
  p_kind text,
  p_credits integer,
  p_rupees numeric,
  p_actor_user uuid,
  p_actor_email text,
  p_note text,
  p_key text
)
returns table (r_ok boolean, r_reason text, r_replayed boolean, r_ledger_id uuid, r_balance integer)
language plpgsql
as $$
declare
  s record;
  existing record;
  new_balance integer;
  lid uuid;
begin
  if p_kind not in ('top_up', 'adjustment') then
    raise exception 'kind must be top_up or adjustment';
  end if;
  if p_actor_user is null then
    raise exception 'a manual credit change needs an actor';
  end if;

  select * into s from public.messaging_settings where tenant_id = p_tenant for update;
  if not found then
    return query select false, 'no_settings'::text, false, null::uuid, 0;
    return;
  end if;

  if p_key is not null then
    select l.id, l.balance_after into existing from public.messaging_credit_ledger l
     where l.tenant_id = p_tenant and l.idempotency_key = p_key;
    if found then
      return query select true, 'replayed'::text, true, existing.id, s.credit_balance;
      return;
    end if;
  end if;

  if p_kind = 'top_up' and (p_credits <= 0 or p_rupees is null) then
    return query select false, 'invalid'::text, false, null::uuid, s.credit_balance;
    return;
  end if;
  if p_kind = 'adjustment' and (p_credits = 0 or p_note is null or btrim(p_note) = '') then
    return query select false, 'invalid'::text, false, null::uuid, s.credit_balance;
    return;
  end if;

  new_balance := s.credit_balance + p_credits;
  if new_balance < 0 then
    return query select false, 'below_zero'::text, false, null::uuid, s.credit_balance;
    return;
  end if;

  update public.messaging_settings set credit_balance = new_balance where tenant_id = p_tenant;
  insert into public.messaging_credit_ledger
    (tenant_id, kind, credits, rupees_received, balance_after,
     actor_kind, actor_user_id, actor_email, note, idempotency_key)
  values (p_tenant, p_kind, p_credits,
          case when p_kind = 'top_up' then p_rupees end, new_balance,
          'platform_admin', p_actor_user, p_actor_email, nullif(btrim(p_note), ''), p_key)
  returning id into lid;

  return query select true, 'ok'::text, false, lid, new_balance;
end $$;

-- Only the owner connection may move credits. (Functions are executable by
-- PUBLIC by default; that is exactly what must not happen here.)
revoke all on function public.messaging_reserve(uuid, uuid, integer) from public;
revoke all on function public.messaging_release(uuid, text) from public;
revoke all on function public.messaging_credit(uuid, text, integer, numeric, uuid, text, text, text) from public;
