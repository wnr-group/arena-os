import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowRight, Lock } from 'lucide-react'
import { getActiveContext } from '@/lib/tenant/context'
import { isOwner } from '@/lib/auth/roles'
import { getUpgradeInfo } from '@/lib/platform/features/upgrade'
import { isFeatureKey } from '@/lib/platform/features/registry'
import { money } from '@/lib/format'

export const metadata = { title: 'Not included in your plan' }

/**
 * Where every plan-gated page sends a visitor whose plan lacks the feature.
 * Informational only: it grants nothing, takes the feature key from the query
 * string purely to choose the wording, and sends anyone who is in fact entitled
 * straight back to the dashboard.
 */
export default async function UpgradePage({
  searchParams,
}: {
  searchParams: Promise<{ feature?: string }>
}) {
  const ctx = await getActiveContext()
  if (!ctx) return null

  const { feature } = await searchParams
  const key = feature && isFeatureKey(feature) ? feature : null
  const info = key ? await getUpgradeInfo(ctx, key) : null
  if (info?.alreadyEntitled) redirect('/dashboard')

  const owner = isOwner(ctx.role)

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-4 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Lock size={22} aria-hidden />
      </span>
      <h1 className="mt-5 text-xl font-bold tracking-tight">
        {info ? `${info.label} isn’t in your plan` : 'This feature isn’t in your plan'}
      </h1>
      {info?.description && <p className="mt-2 text-sm text-muted-foreground">{info.description}</p>}

      <p className="mt-4 text-sm">
        {info && !info.hasLivePlan ? (
          'This workspace doesn’t have an active plan right now.'
        ) : info?.currentPlanName ? (
          <>
            You’re on the <span className="font-semibold">{info.currentPlanName}</span> plan.
          </>
        ) : (
          'Your current plan doesn’t include it.'
        )}
        {info?.unlockedBy && (
          <>
            {' '}
            It’s included from <span className="font-semibold">{info.unlockedBy.name}</span>
            {Number(info.unlockedBy.monthlyPrice) > 0 && (
              <> ({money(info.unlockedBy.currency, info.unlockedBy.monthlyPrice)}/month)</>
            )}
            .
          </>
        )}
      </p>

      <p className="mt-2 text-xs text-muted-foreground">Your data is safe. Nothing has been removed.</p>

      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {owner ? (
          <Link
            href="/dashboard/settings/billing"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary-hover"
          >
            See plans and upgrade <ArrowRight size={14} aria-hidden />
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">Ask the account owner to upgrade the plan.</p>
        )}
        <Link
          href="/dashboard"
          className="rounded-lg border px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted"
        >
          Back to dashboard
        </Link>
      </div>
    </div>
  )
}
