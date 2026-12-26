import { gatePage } from '@/lib/platform/feature-gate'

/** Plan gate for the whole segment (see lib/platform/feature-gate.ts). */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await gatePage('module.pricing_offers')
  return <>{children}</>
}
