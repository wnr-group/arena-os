-- ============================================================================
-- Arena OS — 0189 roster & shift management
--
-- Builds on 0007 (rosters / shifts) instead of replacing it:
--   * shift_templates          reusable named shifts, per branch or tenant-wide
--   * shifts (extended)        a Weekly Off kind, cancellation, break, provenance
--   * recurring_schedules      an employee's weekly pattern + effective dates
--   * recurring_schedule_days  one row per weekday of that pattern
--   * shift_history            append-only trail of every change to a shift
--
-- Roster is PLANNING only. Nothing here touches `attendance`, and a day with no
-- shifts row is "unassigned" (not absent); a Weekly Off is its own row kind.
--
-- A shift SNAPSHOTS its name, times and break from the template when created, so
-- editing a template never rewrites assignments that already exist.
-- ============================================================================

-- ── 1. templates ────────────────────────────────────────────────────────────
create table if not exists public.shift_templates (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  branch_id    uuid references public.branches(id) on delete restrict, -- null = every branch
  name         text not null,
  type         public.shift_type not null default 'morning',            -- colour family
  starts       time not null,
  ends         time not null,                                           -- <= starts means it ends next day
  break_minutes integer not null default 0,
  break_paid   boolean not null default false,
  description  text,
  color        text,
  is_active    boolean not null default true,
  created_by   uuid references public.memberships(id) on delete set null,
  updated_by   uuid references public.memberships(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint shift_templates_break_nonneg check (break_minutes >= 0),
  constraint shift_templates_not_empty check (starts <> ends)
);
create unique index if not exists uq_shift_templates_name
  on public.shift_templates (tenant_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index if not exists idx_shift_templates_tenant on public.shift_templates (tenant_id, is_active);
drop trigger if exists trg_shift_templates_updated on public.shift_templates;
create trigger trg_shift_templates_updated before update on public.shift_templates
  for each row execute function public.set_updated_at();

-- ── 2. recurring patterns ───────────────────────────────────────────────────
create table if not exists public.recurring_schedules (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  branch_id      uuid not null references public.branches(id) on delete restrict,
  membership_id  uuid not null references public.memberships(id) on delete cascade,
  effective_from date not null,
  effective_to   date,
  status         text not null default 'active',
  note           text,
  created_by     uuid references public.memberships(id) on delete set null,
  updated_by     uuid references public.memberships(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint recurring_schedules_status check (status in ('active', 'paused', 'ended')),
  constraint recurring_schedules_range check (effective_to is null or effective_to >= effective_from)
);
create index if not exists idx_recurring_schedules_member
  on public.recurring_schedules (tenant_id, membership_id, status);
drop trigger if exists trg_recurring_schedules_updated on public.recurring_schedules;
create trigger trg_recurring_schedules_updated before update on public.recurring_schedules
  for each row execute function public.set_updated_at();

create table if not exists public.recurring_schedule_days (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  schedule_id uuid not null references public.recurring_schedules(id) on delete cascade,
  weekday     smallint not null,                        -- ISO: 1 = Monday … 7 = Sunday
  kind        text not null,                            -- 'shift' | 'off'
  template_id uuid references public.shift_templates(id) on delete restrict,
  constraint recurring_days_weekday check (weekday between 1 and 7),
  constraint recurring_days_kind check (kind in ('shift', 'off')),
  constraint recurring_days_template check (kind = 'off' or template_id is not null),
  unique (schedule_id, weekday)
);

-- ── 3. shifts: extend, never duplicate ──────────────────────────────────────
alter table public.shifts alter column type drop not null;
alter table public.shifts alter column starts drop not null;
alter table public.shifts alter column ends drop not null;

alter table public.shifts
  add column if not exists kind                  text not null default 'work',
  add column if not exists status                text not null default 'scheduled',
  add column if not exists source                text not null default 'manual',
  add column if not exists template_id           uuid references public.shift_templates(id) on delete set null,
  add column if not exists shift_name            text,
  add column if not exists break_minutes         integer not null default 0,
  add column if not exists break_paid            boolean not null default false,
  add column if not exists note                  text,
  add column if not exists override_reason       text,
  add column if not exists recurring_schedule_id uuid references public.recurring_schedules(id) on delete set null,
  add column if not exists created_by            uuid references public.memberships(id) on delete set null,
  add column if not exists updated_by            uuid references public.memberships(id) on delete set null,
  add column if not exists cancelled_at          timestamptz,
  add column if not exists cancelled_by          uuid references public.memberships(id) on delete set null;

do $$ begin
  alter table public.shifts add constraint shifts_kind check (kind in ('work', 'weekly_off'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.shifts add constraint shifts_status check (status in ('scheduled', 'cancelled'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.shifts add constraint shifts_source check (source in ('manual', 'recurring', 'copy', 'bulk'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.shifts add constraint shifts_break_nonneg check (break_minutes >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.shifts add constraint shifts_work_has_times
    check (kind = 'weekly_off' or (starts is not null and ends is not null and starts <> ends));
exception when duplicate_object then null; end $$;

update public.shifts
   set shift_name = initcap(type::text)
 where shift_name is null and type is not null;

-- One identical live shift per person per day; one live Weekly Off per day;
-- one generated row per recurring schedule per date (idempotent generation —
-- an overridden or cancelled row keeps its schedule id, so it is never
-- regenerated behind the admin's back).
-- uq_shifts_member_slot is created in section 4b, after the duplicate check.
create unique index if not exists uq_shifts_member_off
  on public.shifts (membership_id, shift_date)
  where kind = 'weekly_off' and status = 'scheduled';
create unique index if not exists uq_shifts_recurring_date
  on public.shifts (recurring_schedule_id, shift_date)
  where recurring_schedule_id is not null;
create index if not exists idx_shifts_branch_date on public.shifts (tenant_id, branch_id, shift_date);

-- ── 4. history (append-only) ────────────────────────────────────────────────
create table if not exists public.shift_history (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  shift_id            uuid,                       -- no FK: the trail outlives a deleted shift
  membership_id       uuid,
  branch_id           uuid,
  shift_date          date,
  action              text not null,
  before              jsonb,
  after               jsonb,
  reason              text,
  actor_membership_id uuid references public.memberships(id) on delete set null,
  created_at          timestamptz not null default now()
);
create index if not exists idx_shift_history_shift on public.shift_history (tenant_id, shift_id, created_at);
create index if not exists idx_shift_history_member on public.shift_history (tenant_id, membership_id, shift_date);

-- ── 4b. identical live shifts: resolve duplicates, then enforce ─────────────
-- Before this migration public.shifts (0007) had no uniqueness at all, so a
-- database may already hold the same employee / date / start / end twice, and
-- creating the unique index below would then fail and block the deploy. Resolve
-- those first, WITHOUT deleting anything: keep the oldest row and mark the later
-- identical ones cancelled (the index is partial, so a cancelled row is outside
-- it), with a shift_history row for each. Idempotent: once resolved there is
-- nothing left to find.
--
-- The one case that is NOT resolved automatically is the same employee holding an
-- identical slot in two DIFFERENT branches: which branch is right is a human
-- decision, so the migration stops and says how many to look at. To find them:
--   select membership_id, shift_date, starts, ends, array_agg(distinct branch_id)
--     from public.shifts where kind = 'work' and status = 'scheduled'
--    group by 1, 2, 3, 4 having count(distinct branch_id) > 1;
-- >>> dedupe
do $$
declare
  cross_branch integer;
  resolved     integer;
begin
  select count(*) into cross_branch from (
    select 1 from public.shifts
     where kind = 'work' and status = 'scheduled'
     group by membership_id, shift_date, starts, ends
    having count(distinct branch_id) > 1
  ) x;
  if cross_branch > 0 then
    raise exception
      '0189: % employee shift slot(s) are duplicated across different branches; resolve them by hand (see the query in section 4b) and re-run',
      cross_branch;
  end if;

  with ranked as (
    select id, tenant_id, membership_id, branch_id, shift_date,
           row_number() over (
             partition by membership_id, shift_date, starts, ends
             order by created_at, id
           ) as rn
      from public.shifts
     where kind = 'work' and status = 'scheduled'
  ),
  cancelled as (
    update public.shifts s
       set status = 'cancelled', cancelled_at = now()
      from ranked r
     where s.id = r.id and r.rn > 1
    returning s.id, s.tenant_id, s.membership_id, s.branch_id, s.shift_date
  )
  insert into public.shift_history
    (tenant_id, shift_id, membership_id, branch_id, shift_date, action, reason)
  select tenant_id, id, membership_id, branch_id, shift_date,
         'deduplicated', 'migration 0189: identical to an earlier live shift for this employee and time'
    from cancelled;

  get diagnostics resolved = row_count;
  if resolved > 0 then
    raise notice '0189: cancelled % duplicate shift(s); see shift_history (action = deduplicated)', resolved;
  end if;
end $$;
-- <<< dedupe

-- One identical live shift per person per day.
create unique index if not exists uq_shifts_member_slot
  on public.shifts (membership_id, shift_date, starts, ends)
  where kind = 'work' and status = 'scheduled';

-- ── 5. RLS + grants ─────────────────────────────────────────────────────────
alter table public.shift_templates         enable row level security;
alter table public.recurring_schedules     enable row level security;
alter table public.recurring_schedule_days enable row level security;
alter table public.shift_history           enable row level security;

drop policy if exists shift_templates_rw on public.shift_templates;
create policy shift_templates_rw on public.shift_templates
  for all using (tenant_id in (select public.auth_tenant_ids()))
          with check (tenant_id in (select public.auth_tenant_ids()));
drop policy if exists recurring_schedules_rw on public.recurring_schedules;
create policy recurring_schedules_rw on public.recurring_schedules
  for all using (tenant_id in (select public.auth_tenant_ids()))
          with check (tenant_id in (select public.auth_tenant_ids()));
drop policy if exists recurring_schedule_days_rw on public.recurring_schedule_days;
create policy recurring_schedule_days_rw on public.recurring_schedule_days
  for all using (tenant_id in (select public.auth_tenant_ids()))
          with check (tenant_id in (select public.auth_tenant_ids()));
drop policy if exists shift_history_select on public.shift_history;
create policy shift_history_select on public.shift_history
  for select using (tenant_id in (select public.auth_tenant_ids()));
drop policy if exists shift_history_insert on public.shift_history;
create policy shift_history_insert on public.shift_history
  for insert with check (tenant_id in (select public.auth_tenant_ids()));

-- Templates are deactivated, never deleted.
grant select, insert, update                 on public.shift_templates         to arena_app;
grant select, insert, update, delete         on public.recurring_schedules     to arena_app;
grant select, insert, update, delete         on public.recurring_schedule_days to arena_app;
grant select, insert                         on public.shift_history           to arena_app;
