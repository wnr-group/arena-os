/** Rows-per-page choices shared by the paginated tables (server and client). */
export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100]

/** Read a ?size= value, falling back when it is missing or not one of the offered sizes. */
export function parsePageSize(raw: unknown, fallback: number, options: number[] = PAGE_SIZE_OPTIONS): number {
  const n = Number(raw)
  return Number.isInteger(n) && options.includes(n) ? n : fallback
}
