/**
 * Shared (client + server) vocabulary for "Book a demo": the call windows, the
 * optional survey's options and the booking statuses. No server-only imports —
 * the modal on the marketing site and the admin tables both read this.
 */

/** The window the visitor wants to be CALLED in (IST). A hint for the team, not an appointment. */
export const DEMO_WINDOWS = [
  { key: '10_12', label: '10 AM to 12 PM' },
  { key: '14_16', label: '2 PM to 4 PM' },
  { key: '18_20', label: '6 PM to 8 PM' },
] as const
export type DemoWindowKey = (typeof DEMO_WINDOWS)[number]['key']
export const DEMO_WINDOW_KEYS = DEMO_WINDOWS.map((w) => w.key) as [DemoWindowKey, ...DemoWindowKey[]]

export function windowLabel(key: string): string {
  return DEMO_WINDOWS.find((w) => w.key === key)?.label ?? key
}

type Option = { key: string; label: string }

export const SURVEY_VENUES: Option[] = [
  { key: 'gaming_cafe', label: 'Gaming Cafe' },
  { key: 'restaurant', label: 'Restaurant' },
  { key: 'recording_studio', label: 'Recording Studio' },
  { key: 'podcast_studio', label: 'Podcast Studio' },
  { key: 'dance_studio', label: 'Dance Studio' },
  { key: 'vr_centre', label: 'VR Centre' },
]
/** Options an earlier survey offered. Not shown any more, but bookings already saved with them keep reading properly. */
const LEGACY_VENUES: Option[] = [
  { key: 'cafe', label: 'Café' },
  { key: 'salon', label: 'Salons' },
  { key: 'gaming', label: 'Gaming / Arcade' },
  { key: 'studio', label: 'Dance / Recording Studio' },
  { key: 'outdoor', label: 'Outdoor / Turfs' },
]
export const SURVEY_PROBLEMS: Option[] = [
  { key: 'double_booking', label: 'Double bookings & clashes' },
  { key: 'billing_leaks', label: 'Overtime & billing leaks' },
  { key: 'kitchen_kot', label: 'Disconnected kitchen KOT' },
  { key: 'upi_advances', label: 'Chasing UPI advances' },
]
export const SURVEY_SYSTEMS: Option[] = [
  { key: 'paper', label: 'Excel / Paper Register' },
  { key: 'generic_pos', label: 'Generic POS' },
  { key: 'separate_apps', label: 'Separate Apps' },
  { key: 'new_launch', label: 'New Launch' },
]
export const SURVEY_AUTOMATE: Option[] = [
  { key: 'timers_billing', label: 'Live Timers & Billing' },
  { key: 'upi_booking', label: '0% UPI Booking Site' },
  { key: 'kds_tabs', label: 'KDS & Merged Tabs' },
  { key: 'payroll_pnl', label: 'Payroll & P&L' },
]

function labelOf(options: Option[], key: string | undefined | null): string | null {
  if (!key) return null
  return options.find((o) => o.key === key)?.label ?? key
}
export const venueLabel = (k: string) => labelOf(SURVEY_VENUES, k) ?? labelOf(LEGACY_VENUES, k) ?? k
export const problemLabel = (k?: string | null) => labelOf(SURVEY_PROBLEMS, k)
export const systemLabel = (k?: string | null) => labelOf(SURVEY_SYSTEMS, k)
export const automateLabel = (k?: string | null) => labelOf(SURVEY_AUTOMATE, k)

export const DEMO_STATUSES = ['pending', 'confirmed', 'rescheduled', 'completed', 'cancelled', 'no_show'] as const
export type DemoStatus = (typeof DEMO_STATUSES)[number]

export const STATUS_LABEL: Record<DemoStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  rescheduled: 'Rescheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
}

/** Statuses that hold a representative's time. Everything else releases it. */
export const ACTIVE_STATUSES: DemoStatus[] = ['confirmed', 'rescheduled']

/** Where each status may go next. Completed / cancelled / no-show are final. */
export const NEXT_STATUSES: Record<DemoStatus, DemoStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['rescheduled', 'completed', 'no_show', 'cancelled'],
  rescheduled: ['rescheduled', 'completed', 'no_show', 'cancelled'],
  completed: [],
  cancelled: [],
  no_show: [],
}

export const DEMO_TIMEZONE = 'Asia/Kolkata'
