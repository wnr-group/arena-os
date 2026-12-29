'use client'

import { useActionState, useState } from 'react'
import { ArrowRight, Loader2, Mail } from 'lucide-react'
import { login, type LoginState } from '@/lib/actions/auth'
import { PasswordField, TextField, primaryButton } from '@/components/auth/fields'

const initial: LoginState = {}

/**
 * The sign-in form.
 *
 * Split out of page.tsx so that page can be a SERVER component and turn an
 * already-signed-in visitor away before this ever renders — see the note
 * there. The form still posts to the `login` server action as plain form data
 * (the password field is controlled only so it can be shown / hidden; it keeps
 * its `name`, so nothing about the submission changed).
 */
export function LoginForm({ next }: { next?: string | null }) {
  const [state, formAction, pending] = useActionState(login, initial)
  const [password, setPassword] = useState('')

  return (
    <form action={formAction} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}

      <TextField label="Email" name="email" type="email" icon={Mail} autoComplete="email" autoFocus required placeholder="you@yourvenue.in" />
      <PasswordField label="Password" name="password" autoComplete="current-password" required value={password} onChange={setPassword} placeholder="Your password" />

      {state.error && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive">
          {state.error}
        </p>
      )}

      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? <Loader2 size={17} className="animate-spin" aria-hidden /> : null}
        {pending ? 'Signing in…' : 'Sign in'}
        {!pending && <ArrowRight size={17} aria-hidden />}
      </button>
    </form>
  )
}
