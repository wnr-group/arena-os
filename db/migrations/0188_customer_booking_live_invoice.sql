-- ============================================================================
-- Arena OS — 0188 customer_booking_has_live_invoice (M44 #1)
--
-- A booking with a live (non-void) invoice must not be cancelled before staff
-- refund and void it, or a cancelled booking is left holding a paid invoice.
-- Staff cancel enforces this in setBookingStatus; the customer portal reads
-- through RLS and cannot see invoices, so — like customer_booking_meta() (0047)
-- — it asks a security-definer function that answers only for the customer's
-- own booking. Purely additive.
-- ============================================================================
create or replace function public.customer_booking_has_live_invoice(p_booking_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
      from public.bookings b
      join public.invoices i on i.booking_id = b.id and i.tenant_id = b.tenant_id
     where b.id = p_booking_id
       and b.customer_id = public.current_customer_id()
       and i.status <> 'void'
  );
$$;

grant execute on function public.customer_booking_has_live_invoice(uuid) to arena_app;
