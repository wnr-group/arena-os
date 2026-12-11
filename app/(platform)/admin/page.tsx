import { Building2, CheckCircle2, Hourglass, Users } from 'lucide-react'
import { listCompanies } from '@/lib/platform/data'
import { listPlans } from '@/lib/platform/plans/data'
import { getCurrentUser } from '@/lib/auth/session'
import { rootDomain } from '@/lib/tenant/subdomain'
import { CreateCompanyButton } from '@/components/platform/CreateCompanyButton'
import { CompaniesTable, type CompanyRow } from '@/components/platform/CompaniesTable'
import { PageHeader, StatCard } from '@/components/platform/ui/primitives'

const INDUSTRY_LABELS: Record<string, string> = {
  gaming_cafe: 'Gaming Cafe',
  recording_studio: 'Recording Studio',
  podcast_studio: 'Podcast Studio',
  dance_studio: 'Dance Studio',
  vr_centre: 'VR Centre',
  restaurant: 'Restaurant',
  other: 'Business',
}

export default async function AdminHome() {
  // Layout renders the "platform admins only" screen; return early so we never
  // fetch cross-tenant data for a non-admin (which would leak into the payload).
  const user = await getCurrentUser()
  if (!user?.isPlatformAdmin) return null

  // The table filters client-side and the stat cards total every company, so
  // this page loads the whole list rather than one page of it.
  const { rows: companies } = await listCompanies({ pageSize: 10_000 })
  const domain = rootDomain()

  // Creating a company REQUIRES choosing a plan — an admin-created tenant with
  // no subscription opens with payroll, expenses and reports refused (M16's
  // gates are fail-closed). Active plans only: a retired one exists to
  // grandfather the tenants already on it, never to start a new company.
  const plans = (await listPlans())
    .filter((p) => p.active)
    .map((p) => ({
      id: p.id,
      name: p.name,
      monthlyPrice: p.monthlyPrice,
      annualPrice: p.annualPrice,
      currency: p.currency,
    }))

  const rows: CompanyRow[] = companies.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    industry: c.industry,
    status: c.status,
    memberCount: Number(c.memberCount),
    createdAt: c.createdAt.toISOString(),
  }))
  const count = (status: string) => rows.filter((r) => r.status === status).length
  const members = rows.reduce((n, r) => n + r.memberCount, 0)

  return (
    <div>
      <PageHeader
        title="Companies"
        description="Every business on Arena OS, each isolated by subdomain and row-level security."
        actions={<CreateCompanyButton plans={plans} />}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Companies" value={rows.length} hint="Onboarded in total" icon={Building2} />
        <StatCard label="Active" value={count('active')} hint="Paying and live" icon={CheckCircle2} tone="success" />
        <StatCard label="On trial" value={count('trial')} hint="Not yet converted" icon={Hourglass} tone="primary" />
        <StatCard label="Team members" value={members} hint="Across all companies" icon={Users} tone="neutral" />
      </div>

      <CompaniesTable rows={rows} domain={domain} industryLabels={INDUSTRY_LABELS} />
    </div>
  )
}
