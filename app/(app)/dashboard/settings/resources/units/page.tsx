import { redirect } from 'next/navigation'
import { InfoNote } from '@/components/ui/InfoNote'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { listResourceTypes, listResourcesPage, listResourceSetups, RESOURCE_STATUSES, type ResourceStatusFilter } from '@/lib/booking/data'
import { Pager } from '@/components/reports/Pager'
import { withUser } from '@/db'
import { branches } from '@/db/schema'
import { and, eq } from 'drizzle-orm'
import { ResourcesManager } from '@/components/settings/ResourcesManager'
import type { ResourceSetupRow } from '@/components/settings/ResourceSetupsModal'

export default async function ResourcesUnitsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; status?: string; page?: string }>
}) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  if (!isManager(ctx.role)) redirect('/dashboard')

  // primary branch for this tenant (scheduling entities hang off a branch)
  const [branch] = await withUser(ctx.user.id, (tx) =>
    tx
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(and(eq(branches.tenantId, ctx.tenant.id), eq(branches.isPrimary, true)))
      .limit(1),
  )

  if (!branch) {
    return <div className="p-6 text-sm text-muted-foreground">No branch configured.</div>
  }

  const sp = await searchParams
  const q = sp.q?.trim() ?? ''
  const status = RESOURCE_STATUSES.find((s): s is ResourceStatusFilter => s === sp.status)

  const types = await listResourceTypes(ctx)
  // An unknown ?type= is ignored rather than filtering the list to nothing.
  const typeId = types.find((t) => t.id === sp.type)?.id
  const { rows: res, stats, ...paging } = await listResourcesPage(ctx, branch.id, {
    q,
    typeId,
    status,
    page: Number(sp.page) || 1,
  })
  // Setups only for the resources on this page.
  const setups = await listResourceSetups(
    ctx,
    branch.id,
    res.map((r) => r.id),
  )

  const hrefFor = (n: number) => {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (typeId) params.set('type', typeId)
    if (status) params.set('status', status)
    if (n > 1) params.set('page', String(n))
    const qs = params.toString()
    return qs ? `/dashboard/settings/resources/units?${qs}` : '/dashboard/settings/resources/units'
  }

  // M24 #3: group by resourceId for ResourcesManager's per-unit Setups editor.
  // rateUnit is narrowed from the column's plain `text` type — the DB's own
  // check constraint (0099_studio_setups.sql) is what actually enforces it's
  // always 'hour' or 'day'.
  const setupsByResource: Record<string, ResourceSetupRow[]> = {}
  for (const s of setups) {
    ;(setupsByResource[s.resourceId] ??= []).push({
      id: s.id,
      resourceId: s.resourceId,
      name: s.name,
      rate: s.rate,
      rateUnit: s.rateUnit === 'day' ? 'day' : 'hour',
      isActive: s.isActive,
      sortOrder: s.sortOrder,
      photos: s.photos,
    })
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Resources"
        description="Add each individual thing customers can book, like Station 1 or Table 4, under one of your resource types. You can mark each one as available, under maintenance or inactive."
      />
      {types.length === 0 && (
        <InfoNote tone="warning" className="mb-5">
          You have no resource types yet. Create one on the <strong>Resource types</strong> tab first — every resource belongs to a type.
        </InfoNote>
      )}
      <ResourcesManager
        branchId={branch.id}
        currency={ctx.tenant.currency}
        industry={ctx.tenant.industry}
        types={types.map((t) => ({
          id: t.id,
          name: t.name,
          hourlyRate: t.hourlyRate,
          imageUrl: t.imageUrl,
          isActive: t.isActive,
        }))}
        resources={res.map((r) => ({
          id: r.id,
          name: r.name,
          status: r.status,
          resourceTypeId: r.resourceTypeId,
          typeName: r.typeName,
          rateOverride: r.rateOverride,
          imageUrl: r.imageUrl,
          description: r.description,
          typeImageUrl: r.typeImageUrl,
          typeDescription: r.typeDescription,
          qrToken: r.qrToken,
          minSeats: r.minSeats,
          maxSeats: r.maxSeats,
        }))}
        stats={stats}
        query={{ q, typeId: typeId ?? 'all', status: status ?? 'all', total: paging.total }}
        pager={<Pager info={paging} label="Resources" hrefFor={hrefFor} />}
        setupsByResource={setupsByResource}
      />
    </div>
  )
}
