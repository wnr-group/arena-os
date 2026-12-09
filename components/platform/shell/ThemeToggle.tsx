'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

const KEY = 'arena-admin-theme'

/**
 * Light/dark for the platform admin only. The dark tokens already exist in
 * globals.css behind [data-theme='dark']; this sets the attribute on <html>
 * while the admin is mounted and removes it on leave, so it never leaks into
 * the venue dashboards or the public site.
 */
export function ThemeToggle() {
  const [dark, setDark] = useState(false)

  useEffect(() => {
    let saved: string | null = null
    try {
      saved = localStorage.getItem(KEY)
    } catch {
      /* storage blocked: stay light */
    }
    const initial = saved === 'dark'
    setDark(initial)
    if (initial) document.documentElement.setAttribute('data-theme', 'dark')
    return () => document.documentElement.removeAttribute('data-theme')
  }, [])

  function toggle() {
    const next = !dark
    setDark(next)
    if (next) document.documentElement.setAttribute('data-theme', 'dark')
    else document.documentElement.removeAttribute('data-theme')
    try {
      localStorage.setItem(KEY, next ? 'dark' : 'light')
    } catch {
      /* ignore */
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {dark ? <Sun size={17} aria-hidden /> : <Moon size={17} aria-hidden />}
    </button>
  )
}
