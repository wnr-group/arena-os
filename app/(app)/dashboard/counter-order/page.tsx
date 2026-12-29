import { redirect } from 'next/navigation'

/**
 * The sidebar's "Counter Order" entry. Counter orders are rung up from the
 * Bookings page (its "Counter order" button), so this route only sends people
 * there. It grants nothing: that page and its server actions re-check the venue
 * type, role and plan module (counterOrdersAvailable).
 */
export default function CounterOrderPage() {
  redirect('/dashboard/bookings')
}
