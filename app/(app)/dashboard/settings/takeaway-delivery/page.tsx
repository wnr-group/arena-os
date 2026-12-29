import { redirect } from 'next/navigation'

// Takeaway & delivery settings now live in a drawer on the Takeaway & Delivery page.
export default function TakeawayDeliverySettingsPage() {
  redirect('/dashboard/orders/takeaway')
}
