import 'server-only'
import { getActiveContext, type ActiveContext } from '@/lib/tenant/context'
import { isManager, isOwner } from './roles'

/** Options every guard takes. */
export type GuardOptions = {
  /**
   * Let the call through while the workspace is locked (its free demo ran out and nothing has paid for it).
   * ONLY the billing actions that choose and pay for a plan set this — everything else is refused.
   */
  allowLocked?: boolean
}

export const DEMO_LOCKED_MESSAGE = 'Your free demo has ended. Choose a plan to keep using this workspace.'

/** Active tenant context or an Error (caller in an action returns the message). */
export async function requireContext(opts: GuardOptions = {}): Promise<ActiveContext> {
  const ctx = await getActiveContext()
  if (!ctx) throw new AuthError('Not signed in to this workspace.')
  if (ctx.demo?.kind === 'locked' && !opts.allowLocked) throw new AuthError(DEMO_LOCKED_MESSAGE)
  return ctx
}

export async function requireManager(opts: GuardOptions = {}): Promise<ActiveContext> {
  const ctx = await requireContext(opts)
  if (!isManager(ctx.role)) throw new AuthError('Only owners and managers can do this.')
  return ctx
}

/** Stricter than requireManager: the business's legal identity is owner-only. */
export async function requireOwner(opts: GuardOptions = {}): Promise<ActiveContext> {
  const ctx = await requireContext(opts)
  if (!isOwner(ctx.role)) throw new AuthError('Owners only.')
  return ctx
}

export class AuthError extends Error {}
