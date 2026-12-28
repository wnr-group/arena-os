-- ============================================================================
-- Arena OS — 0192 advance_payments.applied_amount (M45 #5)
--
-- A cash/card/UPI advance is folded into the invoice's payments, capped at what
-- the bill can take. When the bill is smaller than the advance (a manual session
-- charge can lower it), the difference used to vanish: the tender row was
-- stamped consumed and the excess was nowhere on record. This column keeps the
-- part actually applied, so what the venue still holds is always
--   amount - applied_amount   (and the whole amount for an unconsumed tender).
--
-- Purely additive and nullable. Existing consumed rows stay NULL and are read
-- as fully applied (their excess was never tracked, so none is invented).
-- ============================================================================
alter table public.advance_payments
  add column if not exists applied_amount numeric(10,2);

alter table public.advance_payments drop constraint if exists advance_payments_applied_amount_check;
alter table public.advance_payments add constraint advance_payments_applied_amount_check
  check (applied_amount is null or (applied_amount >= 0 and applied_amount <= amount));

comment on column public.advance_payments.applied_amount is
  'Part of this tender that landed on the invoice (M45 #5). NULL = legacy row, read as fully applied. amount - applied_amount is held by the venue and owed back.';
