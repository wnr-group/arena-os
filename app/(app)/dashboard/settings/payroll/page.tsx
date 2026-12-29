import { redirect } from 'next/navigation'

export default function PayrollIndexPage() {
  redirect('/dashboard/settings/payroll/salary-structures')
}
