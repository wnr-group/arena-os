import { Lock } from 'lucide-react'

/**
 * The only chrome a locked workspace gets, and only around the billing pages: no sidebar, no module links — just
 * a banner saying why, and the plan-purchase flow itself. Links are plain anchors so each lands on a fresh layout
 * (a soft navigation would keep this locked frame around a page that is no longer a billing page).
 */
export function LockedBillingShell({ tenantName, children }: { tenantName: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
        <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-primary">
          <Lock size={16} aria-hidden />
        </span>
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{tenantName}</span>
          <span className="text-muted-foreground"> — your free demo has ended. Purchase a plan to unlock the workspace.</span>
        </p>
        <a href="/dashboard" className="text-sm font-medium text-primary underline-offset-2 hover:underline">
          Back
        </a>
      </header>
      <main>{children}</main>
    </div>
  )
}
