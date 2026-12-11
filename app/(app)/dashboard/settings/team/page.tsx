import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/PageHeader'
import { asc, eq } from 'drizzle-orm'
import { getActiveContext } from '@/lib/tenant/context'
import { isManager } from '@/lib/auth/roles'
import { withUser } from '@/db'
import { memberships } from '@/db/schema'
import { TeamManager } from '@/components/settings/TeamManager'

export default async function TeamPage() {
  const ctx = await getActiveContext()
  if (!ctx) return null
  if (!isManager(ctx.role)) redirect('/dashboard')

  const members = await withUser(ctx.user.id, (tx) =>
    tx
      .select({
        id: memberships.id,
        fullName: memberships.fullName,
        email: memberships.email,
        role: memberships.role,
        status: memberships.status,
      })
      .from(memberships)
      .where(eq(memberships.tenantId, ctx.tenant.id))
      .orderBy(asc(memberships.role), asc(memberships.fullName)),
  )

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <PageHeader title="Team"
        description={`Add the people who work at ${ctx.tenant.name} and choose what each can do. A person's role decides which pages and actions they can use.`}
      />
      <TeamManager
        members={members}
        currentMembershipId={ctx.membershipId}
        currentRole={ctx.role}
      />
    </div>
  )
}
