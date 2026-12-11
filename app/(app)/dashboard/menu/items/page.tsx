import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import {
  listMenuCategories,
  listMenuItemsPage,
  MENU_ITEM_STATUSES,
  type MenuItemStatusFilter,
  listTaxRates,
  listModifierGroups,
  listMenuItemModifierGroupLinks,
} from '@/lib/menu/data'
import { findScopeDefaultTaxRate } from '@/lib/tax-rates/resolve'
import { MenuItemsManager } from '@/components/settings/MenuItemsManager'
import { Pager } from '@/components/reports/Pager'

export default async function MenuItemsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; status?: string; page?: string }>
}) {
  const ctx = await getActiveContext()
  if (!ctx) return null
  if (!isManager(ctx.role)) redirect('/dashboard')

  // Modifiers are a restaurant-only feature (M17 #8) — skip the extra
  // queries entirely for every other industry, same scoping as /floor and
  // /orders/void-requests.
  const isRestaurant = ctx.tenant.industry === 'restaurant'
  const sp = await searchParams
  const q = sp.q?.trim() ?? ''
  const status = MENU_ITEM_STATUSES.find((s): s is MenuItemStatusFilter => s === sp.status)

  const [categories, taxRates, modifierGroupRows] = await Promise.all([
    listMenuCategories(ctx),
    listTaxRates(ctx),
    isRestaurant ? listModifierGroups(ctx) : Promise.resolve([]),
  ])
  // An unknown ?category= is ignored rather than filtering the list to nothing.
  const categoryId = categories.find((c) => c.id === sp.category)?.id
  const { rows: items, stats, ...paging } = await listMenuItemsPage(ctx, {
    q,
    categoryId,
    status,
    page: Number(sp.page) || 1,
  })
  // Modifier links only for the items on this page.
  const itemGroupLinks = isRestaurant
    ? await listMenuItemModifierGroupLinks(
        ctx,
        items.map((i) => i.id),
      )
    : []

  const hrefFor = (n: number) => {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (categoryId) params.set('category', categoryId)
    if (status) params.set('status', status)
    if (n > 1) params.set('page', String(n))
    const qs = params.toString()
    return qs ? `/dashboard/menu/items?${qs}` : '/dashboard/menu/items'
  }

  // Dedupe to one row per group (listModifierGroups is one row per option).
  const modifierGroupsById = new Map<string, { id: string; name: string }>()
  for (const g of modifierGroupRows) {
    if (!modifierGroupsById.has(g.groupId)) modifierGroupsById.set(g.groupId, { id: g.groupId, name: g.groupName })
  }

  const itemModifierGroupIds: Record<string, string[]> = {}
  for (const link of itemGroupLinks) {
    ;(itemModifierGroupIds[link.menuItemId] ??= []).push(link.groupId)
  }

  // The rate an item with no tax_rate_id of its own actually gets charged at
  // (lib/tax-rates/resolve.ts) — shown in the table so "—" never means "not
  // taxed" when it's really "taxed via the tenant's one food rate."
  const autoFoodTaxRate = findScopeDefaultTaxRate(taxRates, 'food')

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Menu Items"
        description="These are the dishes and drinks you sell. Set a price, a photo and whether each one is available. Every item goes under a category."
      />
      <MenuItemsManager
        currency={ctx.tenant.currency}
        categories={categories.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive }))}
        taxRates={taxRates.map((t) => ({ id: t.id, name: t.name, percent: t.percent, appliesTo: t.appliesTo }))}
        autoTaxRate={
          autoFoodTaxRate
            ? { id: autoFoodTaxRate.id, name: autoFoodTaxRate.name, percent: autoFoodTaxRate.percent }
            : null
        }
        items={items.map((i) => ({
          id: i.id,
          name: i.name,
          description: i.description,
          price: i.price,
          status: i.status,
          imageUrl: i.imageUrl,
          sortOrder: i.sortOrder,
          categoryId: i.categoryId,
          categoryName: i.categoryName,
          taxRateId: i.taxRateId,
          taxRateName: i.taxRateName,
        }))}
        stats={stats}
        query={{ q, categoryId: categoryId ?? 'all', status: status ?? 'all', total: paging.total }}
        pager={<Pager info={paging} label="Menu items" hrefFor={hrefFor} />}
        modifierGroups={[...modifierGroupsById.values()]}
        itemModifierGroupIds={itemModifierGroupIds}
        showModifiers={isRestaurant}
      />
    </div>
  )
}
