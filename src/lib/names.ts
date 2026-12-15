import type { Profile } from './types'

/** Preferred display name: uses the nickname the other person gave them, falling back to display_name. */
export function preferredName(
  person: Pick<Profile, 'display_name' | 'nickname'> | null | undefined,
  fallback = 'Someone',
): string {
  const nick = person?.nickname?.trim()
  if (nick) return nick
  const name = person?.display_name?.trim()
  return name || fallback
}
