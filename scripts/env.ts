import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Minimal .env loader for standalone scripts (tsx doesn't load .env the way
 * Next.js does). Later files do not override already-set vars.
 */
export function loadEnv() {
  for (const file of ['.env.local', '.env']) {
    try {
      const text = readFileSync(resolve(process.cwd(), file), 'utf8')
      for (const line of text.split('\n')) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
        if (m && process.env[m[1]] === undefined) {
          process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
        }
      }
    } catch {
      /* file may not exist; ignore */
    }
  }
}

/**
 * Refuse to run a seed script against anything but a local database.
 *
 * Seed scripts connect as the OWNER role (RLS bypassed) and create logins with
 * well-known passwords, so pointing one at a shared or production database
 * would leave open accounts there. Call this before connecting.
 */
export function assertLocalDatabase(url: string, scriptName: string): void {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`${scriptName}: DATABASE_URL_OWNER is not a valid URL — refusing to seed.`)
  }
  // pg lets a `host` / `hostaddr` query parameter override the host in the URL,
  // so `postgres://u:p@localhost/db?host=prod.example.com` would pass the check
  // below yet connect to prod. Refuse any URL that carries one.
  for (const key of parsed.searchParams.keys()) {
    if (['host', 'hostaddr'].includes(key.toLowerCase())) {
      throw new Error(
        `${scriptName}: refusing to seed — the database URL has a "${key}" parameter, which can override the host. Remove it.`,
      )
    }
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '')
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error(
      `${scriptName}: refusing to seed — the database host is "${host}", not localhost. ` +
        'Seed scripts create logins with known passwords and must only run against a local database.',
    )
  }
}
