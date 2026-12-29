import 'server-only'
import { getCurrentUser } from '@/lib/auth/session'

/** The signed-in visitor as the marketing chrome needs to know them, or null when signed out. */
export type MarketingViewer = { name: string | null; email: string } | null

/** Who the "Book a demo" form should prefill, or null when signed out (the form then asks them to sign in). */
export type DemoViewer = { name: string | null; email: string; phone: string | null } | null

export async function getDemoViewer(): Promise<DemoViewer> {
  try {
    const user = await getCurrentUser()
    return user ? { name: user.fullName, email: user.email, phone: user.phone ?? null } : null
  } catch {
    return null
  }
}

/**
 * Resolves the viewer for the marketing navbar/footer/CTA. Uses the real session lookup (not just cookie
 * presence), and a failed lookup must never break a public marketing page, so it degrades to signed out.
 */
export async function getMarketingViewer(): Promise<MarketingViewer> {
  try {
    const user = await getCurrentUser()
    return user ? { name: user.fullName, email: user.email } : null
  } catch {
    return null
  }
}
