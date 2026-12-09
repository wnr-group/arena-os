import type { MemberRole } from '@/lib/auth/roles'

/** "+91 98765 43210" → "••••••3210": only the last four digits survive. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '—'
  const digits = phone.replace(/\D/g, '')
  if (digits.length <= 4) return '••••'
  return `••••••${digits.slice(-4)}`
}

/**
 * Owners see the number a message went to; everyone else who can open the
 * history (managers) sees it masked. Decided on the server — a masked number
 * never has its full form in the payload.
 */
export function phoneForRole(phone: string | null | undefined, role: MemberRole): string {
  return role === 'owner' ? (phone ?? '—') : maskPhone(phone)
}
