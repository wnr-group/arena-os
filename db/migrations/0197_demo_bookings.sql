-- ============================================================================
-- Arena OS — 0197 "Book a demo" requests, scheduling and availability
--
-- A visitor (a signed-in users row) asks for a 15-minute demo call, optionally
-- answering a short survey. A platform admin then confirms an ACTUAL slot; the
-- visitor's preferred window is only a hint for when to call and never holds time.
--
--   demo_bookings                 one row per request (+ the scheduled slot)
--   demo_booking_history          append-only status / schedule / note trail
--   demo_availability_settings    singleton: working days/hours, duration, buffer, notice, horizon
--   demo_blocked_dates            whole days nobody takes demos
--   demo_blocked_slots            a time range on one date nobody takes demos
--   demo_rep_availability         optional per-representative weekly hours
--
-- Platform data, not tenant data: RLS is ON and NO policy / grant is given to
-- arena_app, so a tenant connection can never read or write any of it. Every
-- access goes through the owner connection behind requirePlatformAdmin() (admin)
-- or an own-row user_id check (the requester).
--
-- Double-booking is stopped here as well as in code: an exclusion constraint
-- refuses two ACTIVE (confirmed / rescheduled) appointments for the same
-- representative whose [start, hold_end) ranges overlap. hold_end = end + buffer.
-- Cancelled / completed / no_show / pending rows fall outside the constraint, so
-- they release (or never take) the slot.
--
-- Idempotent and reversible.
-- ============================================================================
create extension if not exists btree_gist;

create table if not exists public.demo_bookings (
  id               uuid primary key default gen_random_uuid(),
  reference        text not null unique check (reference ~ '^DEMO-[A-Z0-9]{6}$'),
  user_id          uuid references public.users(id) on delete set null,

  -- Contact details, copied at request time so the record survives an account change.
  full_name        text not null check (length(btrim(full_name)) between 1 and 100),
  email            text not null check (length(btrim(email)) between 3 and 150),
  phone            text not null check (length(btrim(phone)) between 7 and 30),
  -- The window the visitor wants to be CALLED in. Not an appointment.
  preferred_window text not null check (preferred_window in ('10_12', '14_16', '18_20')),

  -- What the visitor clicked "Book a demo" from (e.g. a module name). Optional.
  interest         text check (interest is null or length(btrim(interest)) between 1 and 100),

  -- Optional survey. NULL when skipped; every key inside is itself optional.
  survey           jsonb check (survey is null or jsonb_typeof(survey) = 'object'),

  status           text not null default 'pending'
                   check (status in ('pending', 'confirmed', 'rescheduled', 'completed', 'cancelled', 'no_show')),

  -- The real appointment, set by an admin. All-or-nothing.
  scheduled_start  timestamptz,
  scheduled_end    timestamptz,
  hold_end         timestamptz,
  duration_minutes integer check (duration_minutes is null or duration_minutes between 5 and 240),
  representative_id uuid references public.users(id) on delete set null,

  admin_notes      text check (admin_notes is null or length(admin_notes) <= 4000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint demo_bookings_schedule_all_or_none check (
    (scheduled_start is null and scheduled_end is null and hold_end is null and duration_minutes is null)
    or (scheduled_start is not null and scheduled_end is not null and hold_end is not null
        and duration_minutes is not null
        and scheduled_end > scheduled_start and hold_end >= scheduled_end)
  ),
  -- A confirmed / rescheduled demo must have a slot and someone to take it.
  constraint demo_bookings_active_needs_slot check (
    status not in ('confirmed', 'rescheduled')
    or (scheduled_start is not null and representative_id is not null)
  ),
  constraint demo_bookings_no_overlap exclude using gist (
    representative_id with =,
    tstzrange(scheduled_start, hold_end, '[)') with &&
  ) where (status in ('confirmed', 'rescheduled') and representative_id is not null)
);

create index if not exists idx_demo_bookings_user      on public.demo_bookings (user_id, created_at desc);
create index if not exists idx_demo_bookings_status    on public.demo_bookings (status, created_at desc);
create index if not exists idx_demo_bookings_created   on public.demo_bookings (created_at desc);
create index if not exists idx_demo_bookings_schedule  on public.demo_bookings (scheduled_start)
  where scheduled_start is not null;

create table if not exists public.demo_booking_history (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references public.demo_bookings(id) on delete cascade,
  actor_id    uuid references public.users(id) on delete set null,
  -- created | confirmed | rescheduled | reassigned | cancelled | completed | no_show | note
  action      text not null check (length(action) between 1 and 30),
  from_status text,
  to_status   text,
  detail      jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists idx_demo_history_booking on public.demo_booking_history (booking_id, created_at);

create table if not exists public.demo_availability_settings (
  id                 boolean primary key default true check (id),   -- singleton
  timezone           text not null default 'Asia/Kolkata',
  -- 0 = Sunday .. 6 = Saturday
  working_days       smallint[] not null default '{1,2,3,4,5,6}'
                     check (working_days <@ array[0,1,2,3,4,5,6]::smallint[]),
  work_start         time not null default '10:00',
  work_end           time not null default '20:00',
  duration_minutes   integer not null default 15 check (duration_minutes between 5 and 240),
  buffer_minutes     integer not null default 0  check (buffer_minutes between 0 and 120),
  min_notice_hours   integer not null default 2  check (min_notice_hours between 0 and 720),
  max_advance_days   integer not null default 30 check (max_advance_days between 1 and 365),
  updated_at         timestamptz not null default now(),
  constraint demo_availability_hours check (work_end > work_start)
);
insert into public.demo_availability_settings (id) values (true) on conflict do nothing;

create table if not exists public.demo_blocked_dates (
  id         uuid primary key default gen_random_uuid(),
  on_date    date not null unique,
  reason     text check (reason is null or length(reason) <= 200),
  created_at timestamptz not null default now()
);

create table if not exists public.demo_blocked_slots (
  id         uuid primary key default gen_random_uuid(),
  on_date    date not null,
  start_time time not null,
  end_time   time not null,
  reason     text check (reason is null or length(reason) <= 200),
  created_at timestamptz not null default now(),
  constraint demo_blocked_slots_order check (end_time > start_time)
);
create index if not exists idx_demo_blocked_slots_date on public.demo_blocked_slots (on_date);

-- Per-representative weekly hours. A representative with NO rows follows the
-- global working days / hours; with rows, those rows are the only hours they take.
create table if not exists public.demo_rep_availability (
  id                uuid primary key default gen_random_uuid(),
  representative_id uuid not null references public.users(id) on delete cascade,
  day_of_week       smallint not null check (day_of_week between 0 and 6),
  start_time        time not null,
  end_time          time not null,
  constraint demo_rep_availability_order check (end_time > start_time),
  constraint demo_rep_availability_unique unique (representative_id, day_of_week, start_time)
);
create index if not exists idx_demo_rep_availability_rep on public.demo_rep_availability (representative_id);

-- RLS on, no policy, no grant to arena_app: owner-role access only.
alter table public.demo_bookings              enable row level security;
alter table public.demo_booking_history       enable row level security;
alter table public.demo_availability_settings enable row level security;
alter table public.demo_blocked_dates         enable row level security;
alter table public.demo_blocked_slots         enable row level security;
alter table public.demo_rep_availability      enable row level security;

-- ROLLBACK (manual):
-- drop table if exists public.demo_rep_availability;
-- drop table if exists public.demo_blocked_slots;
-- drop table if exists public.demo_blocked_dates;
-- drop table if exists public.demo_availability_settings;
-- drop table if exists public.demo_booking_history;
-- drop table if exists public.demo_bookings;
