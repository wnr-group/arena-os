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
  let host: string
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  } catch {
    throw new Error(`${scriptName}: DATABASE_URL_OWNER is not a valid URL — refusing to seed.`)
  }
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error(
      `${scriptName}: refusing to seed — the database host is "${host}", not localhost. ` +
        'Seed scripts create logins with known passwords and must only run against a local database.',
    )
  }
}
