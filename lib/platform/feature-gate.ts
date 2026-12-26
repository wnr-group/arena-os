import 'server-only'
import { getActiveContext } from '@/lib/tenant/context'
import { requireFeaturePage } from './entitlement-guard'

/**
 * One-line page/segment gate: `await gatePage('module.menu')` at the top of a
 * page, or in a segment's layout.
 *
 * Layouts are the right home for a whole section: a layout renders afresh when
 * a visitor ENTERS its segment from outside (a typed URL, a link from another
 * section), which is the case that matters. Moving between pages inside the same
 * segment reuses the layout, but that visitor already passed it a moment ago.
 * Pages that share a segment with a different feature call this themselves.
 *
 * Presentation: the actions behind each page still refuse on their own.
 */
export async function gatePage(key: string): Promise<void> {
  const ctx = await getActiveContext()
  // No context: the app layout already shows the "no access" screen.
  if (ctx) await requireFeaturePage(ctx, key)
}
