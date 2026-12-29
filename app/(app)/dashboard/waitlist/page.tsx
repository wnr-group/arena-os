import { redirect } from 'next/navigation'

/** The waitlist lives in the Floor view's side panel now; keep old links working. */
export default function WaitlistPage() {
  redirect('/dashboard/floor')
}
