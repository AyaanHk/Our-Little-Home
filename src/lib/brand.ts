/** Single source of truth for the default site name across UI, SW, and Edge Functions. */
export const DEFAULT_SITE_NAME = 'Our Little Home'

export function resolveSiteName(siteName?: string | null): string {
  const trimmed = siteName?.trim()
  if (!trimmed || trimmed === 'Our Little Corner') return DEFAULT_SITE_NAME
  return trimmed
}
