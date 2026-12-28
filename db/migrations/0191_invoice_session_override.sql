-- ============================================================================
-- Arena OS — 0191 invoices: persisted session-charge override (M45 #2)
--
-- A manual session charge (M45 #1) replaces the computed session price on one
-- bill. These columns freeze what was computed vs what was billed, why, and
-- who did it, so every override can be reviewed later. The matching audit_log
-- row ('invoice.session_override') is written in the same transaction.
--
-- Purely additive and nullable: existing rows, and every bill with no override,
-- stay NULL. Totals are untouched. These columns are INTERNAL — the invoice and
-- receipt show the billed amount only and never read them.
--
-- A void keeps the voided invoice row (and these columns) as history; a re-bill
-- is a new invoice that starts from the computed price, so its columns are NULL
-- unless a new override is entered.
--
-- RLS: invoices_rw (0018) already scopes every row — and so these columns — to
-- the tenant; no policy change is needed.
-- ============================================================================
alter table public.invoices
  add column if not exists computed_session_charge numeric(10,2),
  add column if not exists billed_session_charge   numeric(10,2),
  add column if not exists session_override_reason text,
  add column if not exists session_override_by_membership_id uuid
    references public.memberships(id) on delete set null;

alter table public.invoices drop constraint if exists invoices_session_override_check;
alter table public.invoices add constraint invoices_session_override_check check (
  (computed_session_charge is null and billed_session_charge is null
     and session_override_reason is null and session_override_by_membership_id is null)
  or
  (computed_session_charge is not null and billed_session_charge is not null
     and computed_session_charge >= 0 and billed_session_charge >= 0
     and session_override_reason is not null)
);

comment on column public.invoices.computed_session_charge is
  'Session charge (before tax) the system computed, frozen when a manual override was applied (M45). NULL = no override.';
comment on column public.invoices.billed_session_charge is
  'Session charge (before tax) actually billed after a manual override (M45). NULL = no override.';
comment on column public.invoices.session_override_reason is
  'Why the session charge was overridden (M45). Internal — never printed on the invoice or receipt.';
comment on column public.invoices.session_override_by_membership_id is
  'Who set the override (M45). Soft pointer, ON DELETE SET NULL — audit_log is the durable record.';
