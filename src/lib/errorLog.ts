/**
 * K-13: Sanitized client-side error log (last 20 entries).
 * NEVER stores private note/letter/message bodies, tokens, emails, or signed URLs.
 */

export interface ClientErrorEntry {
  at: string
  area: string
  code: string
  message: string
}

const MAX_ENTRIES = 20
const entries: ClientErrorEntry[] = []

function sanitizeText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '[token]')
    .slice(0, 140)
}

export function recordClientError(area: string, err: unknown): void {
  const errObj = err && typeof err === 'object' ? (err as { code?: unknown; name?: unknown; message?: unknown }) : null
  const code =
    typeof errObj?.code === 'string'
      ? errObj.code
      : typeof errObj?.name === 'string'
        ? errObj.name
        : 'error'
  const rawMessage =
    typeof errObj?.message === 'string'
      ? errObj.message
      : typeof err === 'string'
        ? err
        : 'Unexpected error'
  const entry: ClientErrorEntry = {
    at: new Date().toISOString(),
    area: area.slice(0, 40),
    code: code.slice(0, 32),
    message: sanitizeText(rawMessage),
  }
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES)
  if (import.meta.env?.DEV) {
    console.warn(`[${entry.area}] ${entry.code}: ${entry.message}`)
  }
}

export function getClientErrorLog(): readonly ClientErrorEntry[] {
  return entries.slice()
}

export function formatClientErrorDetails(appVersion: string): string {
  const lines = [`Our Little Home v${appVersion}`, `Generated: ${new Date().toISOString()}`]
  if (entries.length === 0) {
    lines.push('No recent client errors recorded.')
  } else {
    lines.push(`Recent errors (${entries.length}):`)
    for (const e of entries) {
      lines.push(`- [${e.at}] ${e.area} (${e.code}): ${e.message}`)
    }
  }
  return lines.join('\n')
}

export function clearClientErrorLog(): void {
  entries.length = 0
}
