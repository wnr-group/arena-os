'use server'

import { getActiveContext } from '@/lib/tenant/context'

export type DemoClock =
  | { status: 'none' }
  | { status: 'active'; remainingMs: number }
  | { status: 'locked' }

/**
 * The demo clock as the SERVER sees it right now — what the countdown re-syncs to.
 *
 * Reads through getActiveContext() (membership-checked, RLS-scoped) rather than a guard, because a locked
 * workspace must still be able to ask "am I locked?" without being refused. It returns no data beyond the
 * caller's own workspace's remaining time. The browser's timer is only ever a display of this answer.
 */
export async function getDemoClock(): Promise<DemoClock> {
  const ctx = await getActiveContext()
  const demo = ctx?.demo
  if (!demo || demo.kind === 'none') return { status: 'none' }
  if (demo.kind === 'locked') return { status: 'locked' }
  return { status: 'active', remainingMs: demo.remainingMs }
}
