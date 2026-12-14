import { redirect } from 'next/navigation'

export default function PricingIndexPage() {
  redirect('/dashboard/settings/tax-rates')
}
