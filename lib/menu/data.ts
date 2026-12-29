import 'server-only'
import { and, asc, desc, eq, gte, ilike, inArray, ne, or, sql } from 'drizzle-orm'
import { withUser } from '@/db'
import {
  menuCategories,
  menuItems,
  orderItems,
  orders,
  taxRates,
  modifierGroups,
  modifierOptions,
  menuItemModifierGroups,
} from '@/db/schema'
import type { ActiveContext } from '@/lib/tenant/context'
import { resolveScopeDefaultTaxPercent } from '@/lib/tax-rates/resolve'

export { listTaxRates } from '@/lib/tax-rates/data'

export function listMenuCategories(ctx: ActiveContext) {
  return withUser(ctx.user.id, (tx) =>
    tx
      .select()
      .from(menuCategories)
      .where(eq(menuCategories.tenantId, ctx.tenant.id))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name)),
  )
}

/**
 * Menu items joined with their category name and (optional) tax rate.
 *
 * An item with no tax_rate_id of its own still backfills the tenant's auto
 * default (lib/tax-rates/resolve.ts) onto its taxPercent here — this is what
 * TakeOrderDialog's cart preview and every other menu-items consumer read,
 * so it has to already reflect what createOrderCore (lib/orders/service.ts)
 * will actually charge, not the raw (possibly null) column.
 */
export async function listMenuItems(ctx: ActiveContext) {
  return withUser(ctx.user.id, async (tx) => {
    const rows = await tx
      .select({
        id: menuItems.id,
        name: menuItems.name,
        description: menuItems.description,
        price: menuItems.price,
        status: menuItems.status,
        imageUrl: menuItems.imageUrl,
        sortOrder: menuItems.sortOrder,
        categoryId: menuItems.categoryId,
        categoryName: menuCategories.name,
        taxRateId: menuItems.taxRateId,
        taxRateName: taxRates.name,
        taxPercent: taxRates.percent,
      })
      .from(menuItems)
      .innerJoin(menuCategories, eq(menuCategories.id, menuItems.categoryId))
      .leftJoin(taxRates, eq(taxRates.id, menuItems.taxRateId))
      .where(eq(menuItems.tenantId, ctx.tenant.id))
      .orderBy(asc(menuItems.categoryId), asc(menuItems.sortOrder), asc(menuItems.name))

    if (rows.some((r) => r.taxPercent === null)) {
      const defaultTaxPercent = await resolveScopeDefaultTaxPercent(tx, ctx.tenant.id, 'food')
      if (defaultTaxPercent !== null) {
        for (const r of rows) {
          if (r.taxPercent === null) r.taxPercent = defaultTaxPercent
        }
      }
    }

    return rows
  })
}

export const MENU_ITEMS_PAGE_SIZE = 24

export type MenuItemStatusFilter = 'available' | 'out_of_stock' | 'hidden'
export const MENU_ITEM_STATUSES: readonly MenuItemStatusFilter[] = ['available', 'out_of_stock', 'hidden']

/** Counts per status across the whole menu — independent of search, category and status filters. */
export type MenuItemStats = { total: number; available: number; outOfStock: number; hidden: number }

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * One page of menu items for the settings Items page. Search, category and
 * status narrow only the rows; the stat counts describe the whole menu so the
 * cards stay put while the table is filtered. Same row shape and tax backfill
 * as listMenuItems.
 */
export async function listMenuItemsPage(
  ctx: ActiveContext,
  opts: { q?: string; categoryId?: string; status?: MenuItemStatusFilter; page?: number; pageSize?: number } = {},
) {
  const pageSize = opts.pageSize ?? MENU_ITEMS_PAGE_SIZE
  const scope = eq(menuItems.tenantId, ctx.tenant.id)
  const term = opts.q?.trim()
  const like = term ? `%${escapeLike(term)}%` : null
  const where = and(
    scope,
    opts.categoryId ? eq(menuItems.categoryId, opts.categoryId) : undefined,
    opts.status ? eq(menuItems.status, opts.status) : undefined,
    like ? or(ilike(menuItems.name, like), ilike(menuItems.description, like)) : undefined,
  )

  return withUser(ctx.user.id, async (tx) => {
    const [stats] = await tx
      .select({
        total: sql<number>`count(*)::int`,
        available: sql<number>`count(*) filter (where ${menuItems.status} = 'available')::int`,
        outOfStock: sql<number>`count(*) filter (where ${menuItems.status} = 'out_of_stock')::int`,
        hidden: sql<number>`count(*) filter (where ${menuItems.status} = 'hidden')::int`,
      })
      .from(menuItems)
      .where(scope)

    const [{ n: total }] = await tx.select({ n: sql<number>`count(*)::int` }).from(menuItems).where(where)
    const pageCount = Math.max(1, Math.ceil(total / pageSize))
    const page = Math.min(Math.max(1, opts.page ?? 1), pageCount)

    const rows = await tx
      .select({
        id: menuItems.id,
        name: menuItems.name,
        description: menuItems.description,
        price: menuItems.price,
        status: menuItems.status,
        imageUrl: menuItems.imageUrl,
        sortOrder: menuItems.sortOrder,
        categoryId: menuItems.categoryId,
        categoryName: menuCategories.name,
        taxRateId: menuItems.taxRateId,
        taxRateName: taxRates.name,
        taxPercent: taxRates.percent,
      })
      .from(menuItems)
      .innerJoin(menuCategories, eq(menuCategories.id, menuItems.categoryId))
      .leftJoin(taxRates, eq(taxRates.id, menuItems.taxRateId))
      .where(where)
      .orderBy(asc(menuItems.categoryId), asc(menuItems.sortOrder), asc(menuItems.name), asc(menuItems.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    if (rows.some((r) => r.taxPercent === null)) {
      const defaultTaxPercent = await resolveScopeDefaultTaxPercent(tx, ctx.tenant.id, 'food')
      if (defaultTaxPercent !== null) {
        for (const r of rows) {
          if (r.taxPercent === null) r.taxPercent = defaultTaxPercent
        }
      }
    }

    return { rows, stats: stats as MenuItemStats, total, page, pageSize, pageCount }
  })
}

/**
 * Every modifier group + its options (M17 #8), tenant-wide — the menu
 * settings "Modifiers" page, and reusable wherever the full catalogue (not
 * scoped to one item) is needed. Flat rows, one per (group, option) pair —
 * a group with no options yet still has one row (optionId null) via the
 * left join.
 */
export function listModifierGroups(ctx: ActiveContext) {
  return withUser(ctx.user.id, (tx) =>
    tx
      .select({
        groupId: modifierGroups.id,
        groupName: modifierGroups.name,
        minSelect: modifierGroups.minSelect,
        maxSelect: modifierGroups.maxSelect,
        required: modifierGroups.required,
        groupSortOrder: modifierGroups.sortOrder,
        optionId: modifierOptions.id,
        optionName: modifierOptions.name,
        priceDelta: modifierOptions.priceDelta,
        optionSortOrder: modifierOptions.sortOrder,
      })
      .from(modifierGroups)
      .leftJoin(modifierOptions, eq(modifierOptions.groupId, modifierGroups.id))
      .where(eq(modifierGroups.tenantId, ctx.tenant.id))
      .orderBy(
        asc(modifierGroups.sortOrder),
        asc(modifierGroups.name),
        asc(modifierOptions.sortOrder),
        asc(modifierOptions.name),
      ),
  )
}

/**
 * Which modifier groups are attached to which menu items — just the link,
 * for MenuItemsManager's ItemModal checkbox list (pre-check + save the
 * attached set). See listMenuItemModifierGroups below for the fuller,
 * option-detail version the order-taking screens need.
 */
export function listMenuItemModifierGroupLinks(ctx: ActiveContext, menuItemIds?: string[]) {
  if (menuItemIds && menuItemIds.length === 0) return Promise.resolve([])
  return withUser(ctx.user.id, (tx) =>
    tx
      .select({ menuItemId: menuItemModifierGroups.menuItemId, groupId: menuItemModifierGroups.groupId })
      .from(menuItemModifierGroups)
      .where(
        and(
          eq(menuItemModifierGroups.tenantId, ctx.tenant.id),
          menuItemIds ? inArray(menuItemModifierGroups.menuItemId, menuItemIds) : undefined,
        ),
      ),
  )
}

/**
 * Every menu item's attached modifier groups, with full option detail — what
 * the waiter fast-order screen (TakeOrderDialog) needs to prompt for
 * required choices before an item can be added to the cart. Tenant-wide in
 * one query rather than per-item, same "read once, match in memory" shape
 * as listMostOrderedItemIds below.
 */
export function listMenuItemModifierGroups(ctx: ActiveContext) {
  return withUser(ctx.user.id, (tx) =>
    tx
      .select({
        menuItemId: menuItemModifierGroups.menuItemId,
        itemGroupSortOrder: menuItemModifierGroups.sortOrder,
        groupId: modifierGroups.id,
        groupName: modifierGroups.name,
        minSelect: modifierGroups.minSelect,
        maxSelect: modifierGroups.maxSelect,
        required: modifierGroups.required,
        optionId: modifierOptions.id,
        optionName: modifierOptions.name,
        priceDelta: modifierOptions.priceDelta,
        optionSortOrder: modifierOptions.sortOrder,
      })
      .from(menuItemModifierGroups)
      .innerJoin(modifierGroups, eq(modifierGroups.id, menuItemModifierGroups.groupId))
      .leftJoin(modifierOptions, eq(modifierOptions.groupId, modifierGroups.id))
      .where(eq(menuItemModifierGroups.tenantId, ctx.tenant.id))
      .orderBy(
        asc(menuItemModifierGroups.sortOrder),
        asc(modifierGroups.sortOrder),
        asc(modifierOptions.sortOrder),
        asc(modifierOptions.name),
      ),
  )
}

export type MenuItemModifierGroupShape = {
  id: string
  name: string
  minSelect: number
  maxSelect: number
  required: boolean
  options: { id: string; name: string; priceDelta: string }[]
}

/**
 * Reshape listMenuItemModifierGroups' flat rows into menuItemId → its
 * attached groups (each with its options nested) — what TakeOrderDialog's
 * MenuItemOption.modifierGroups expects. A plain in-memory regroup, same
 * "one query, group in JS" shape app/(app)/kitchen/page.tsx already uses for
 * KOT tickets.
 */
export function groupModifierGroupsByMenuItem(
  rows: Awaited<ReturnType<typeof listMenuItemModifierGroups>>,
): Map<string, MenuItemModifierGroupShape[]> {
  const byItem = new Map<string, MenuItemModifierGroupShape[]>()
  for (const row of rows) {
    const groups = byItem.get(row.menuItemId) ?? []
    if (groups.length === 0) byItem.set(row.menuItemId, groups)
    let group = groups.find((g) => g.id === row.groupId)
    if (!group) {
      group = {
        id: row.groupId,
        name: row.groupName,
        minSelect: row.minSelect,
        maxSelect: row.maxSelect,
        required: row.required,
        options: [],
      }
      groups.push(group)
    }
    if (row.optionId) {
      group.options.push({ id: row.optionId, name: row.optionName!, priceDelta: row.priceDelta! })
    }
  }
  return byItem
}

/**
 * The branch's top ordered menu items over a trailing window — the "Popular"
 * quick-add row on the fast-order screen (M17 #3), so a waiter can fire the
 * usual round without searching or hunting through categories. Excludes
 * cancelled orders (never actually served) but otherwise counts every
 * channel, staff and online alike.
 */
export function listMostOrderedItemIds(
  ctx: ActiveContext,
  branchId: string,
  opts: { limit?: number; sinceDays?: number } = {},
) {
  const limit = opts.limit ?? 8
  const since = new Date(Date.now() - (opts.sinceDays ?? 30) * 24 * 60 * 60 * 1000)
  return withUser(ctx.user.id, (tx) =>
    tx
      .select({
        menuItemId: orderItems.menuItemId,
        totalQty: sql<number>`sum(${orderItems.qty})::int`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(
        and(
          eq(orders.tenantId, ctx.tenant.id),
          eq(orders.branchId, branchId),
          ne(orders.status, 'cancelled'),
          gte(orders.createdAt, since),
        ),
      )
      .groupBy(orderItems.menuItemId)
      .orderBy(desc(sql`sum(${orderItems.qty})`))
      .limit(limit),
  )
}
