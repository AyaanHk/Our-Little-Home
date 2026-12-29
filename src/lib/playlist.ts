export type PlaylistVibe =
  | 'romantic'
  | 'cozy'
  | 'late_night'
  | 'road_trip'
  | 'happy'
  | 'nostalgic'
  | 'other'

export interface PlaylistVibeDef {
  id: PlaylistVibe
  label: string
  emoji: string
}

export const PLAYLIST_VIBES: readonly PlaylistVibeDef[] = [
  { id: 'romantic', label: 'Romantic', emoji: '💞' },
  { id: 'cozy', label: 'Cozy', emoji: '☕' },
  { id: 'late_night', label: 'Late night', emoji: '🌙' },
  { id: 'road_trip', label: 'Road trip', emoji: '🚗' },
  { id: 'happy', label: 'Happy', emoji: '☀️' },
  { id: 'nostalgic', label: 'Nostalgic', emoji: '✨' },
  { id: 'other', label: 'Other', emoji: '🎵' },
]

export interface PlaylistItemRow {
  id: string
  created_at: string
  created_by: string
  title: string
  artist: string | null
  url: string
  vibe: PlaylistVibe
  note: string | null
}

/**
 * Strict HTTPS-only validator for shared playlist links (no embeds, no http:,
 * no javascript:/data:, no embedded user:pass@ credentials, max 500 chars).
 */
export function safePlaylistHttpsUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed || trimmed.length > 500) return null
  if (/[\s<>"'`]/.test(trimmed)) return null
  if (!/^https:\/\//i.test(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password) return null
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null
    const out = parsed.toString()
    return out.length <= 500 ? out : null
  } catch {
    return null
  }
}

/** Identifies the music service from a safe HTTPS URL for a friendly pill badge. */
export function playlistSourceLabel(rawUrl: string): { label: string; emoji: string } {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'open.spotify.com' || host.endsWith('.spotify.com') || host === 'spotify.link') {
      return { label: 'Spotify', emoji: '🎧' }
    }
    if (host === 'music.apple.com' || host === 'itunes.apple.com') {
      return { label: 'Apple Music', emoji: '🍎' }
    }
    if (host === 'music.youtube.com') {
      return { label: 'YouTube Music', emoji: '🎶' }
    }
    if (host === 'youtube.com' || host === 'youtu.be' || host === 'm.youtube.com') {
      return { label: 'YouTube', emoji: '▶️' }
    }
    if (host === 'soundcloud.com' || host === 'on.soundcloud.com') {
      return { label: 'SoundCloud', emoji: '☁️' }
    }
    if (host === 'tidal.com' || host === 'listen.tidal.com') {
      return { label: 'Tidal', emoji: '🌊' }
    }
    if (host.endsWith('.bandcamp.com') || host === 'bandcamp.com') {
      return { label: 'Bandcamp', emoji: '💿' }
    }
    return { label: host || 'Link', emoji: '🎵' }
  } catch {
    return { label: 'Link', emoji: '🎵' }
  }
}

export function vibeMetaFor(vibe: string | null | undefined): PlaylistVibeDef {
  return PLAYLIST_VIBES.find((v) => v.id === vibe) ?? PLAYLIST_VIBES[PLAYLIST_VIBES.length - 1]
}
