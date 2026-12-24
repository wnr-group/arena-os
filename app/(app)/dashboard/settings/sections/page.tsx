import { redirect } from 'next/navigation'

// Floor sections are now configured from the Floor page (Floor settings drawer).
export default function SectionsSettingsPage() {
  redirect('/dashboard/floor')
}
