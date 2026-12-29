'use client'

import { useEffect } from 'react'
import { toast } from 'sonner'

/**
 * Confirms a sign-out. Signing out is a server redirect, so the page it lands on
 * cannot be told directly; the redirect adds `?signedout=1` and this shows the
 * toast once, then removes the flag so a refresh does not repeat it.
 */
export function SignedOutToast() {
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('signedout') !== '1') return
    toast.success('You have been signed out', { id: 'signed-out' })
    url.searchParams.delete('signedout')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  }, [])
  return null
}
