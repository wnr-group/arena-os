import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { listMenuCategories } from '@/lib/menu/data'
import { MenuCategoriesManager } from '@/components/settings/MenuCategoriesManager'

export default async function MenuCategoriesPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  if (!isManager(ctx.role)) redirect('/dashboard')

  const categories = await listMenuCategories(ctx)

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader title="Menu Categories"
        description={"Group your menu items into sections guests recognise — Starters, Mains, Drinks. Create the categories first, then assign items to them."}
      />
      <MenuCategoriesManager
        categories={categories.map((c) => ({
          id: c.id,
          name: c.name,
          sortOrder: c.sortOrder,
          isActive: c.isActive,
        }))}
      />
    </div>
  )
}
