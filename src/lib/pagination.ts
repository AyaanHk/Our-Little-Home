/**
 * S-28: Keyset cursor pagination helper for `(created_at, id)` descending lists.
 */

export interface KeysetCursor {
  created_at: string
  id: string
}

export function cursorFromTail<T extends KeysetCursor>(rows: readonly T[]): KeysetCursor | null {
  if (rows.length === 0) return null
  const last = rows[rows.length - 1]
  return { created_at: last.created_at, id: last.id }
}

export function buildKeysetFilter(cursor: KeysetCursor): string {
  const ts = cursor.created_at.replace(/,/g, '')
  const id = cursor.id.replace(/,/g, '')
  return `created_at.lt.${ts},and(created_at.eq.${ts},id.lt.${id})`
}

export function mergeById<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const row of existing) {
    if (!seen.has(row.id)) {
      seen.add(row.id)
      out.push(row)
    }
  }
  for (const row of incoming) {
    if (!seen.has(row.id)) {
      seen.add(row.id)
      out.push(row)
    }
  }
  return out
}
