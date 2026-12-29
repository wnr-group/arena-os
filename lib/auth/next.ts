/**
 * Validates a post-login `next` destination. Only a same-site relative path is
 * accepted — anything that could leave the site ("//evil.com", "/\evil.com",
 * "https://…") reads as no destination, so login can never be turned into an
 * open redirect. Pure, so it is unit-testable.
 */
export function safeNext(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (raw.length === 0 || raw.length > 200) return null
  if (!raw.startsWith('/') || raw.startsWith('//')) return null
  if (raw.includes('\\') || /[\u0000-\u001f]/.test(raw)) return null
  return raw
}
