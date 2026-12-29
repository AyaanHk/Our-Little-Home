import { describe, expect, it } from 'vitest'
import { playlistSourceLabel, safePlaylistHttpsUrl, vibeMetaFor } from './playlist'

describe('playlist helpers', () => {
  it('accepts safe https:// links and rejects unsafe schemes, creds, whitespace, or long URLs', () => {
    expect(safePlaylistHttpsUrl('https://open.spotify.com/track/123abc')).toBe(
      'https://open.spotify.com/track/123abc',
    )
    expect(safePlaylistHttpsUrl('  https://music.apple.com/us/album/foo  ')).toBe(
      'https://music.apple.com/us/album/foo',
    )
    expect(safePlaylistHttpsUrl('http://open.spotify.com/track/123')).toBeNull()
    expect(safePlaylistHttpsUrl('javascript:alert(1)')).toBeNull()
    expect(safePlaylistHttpsUrl('data:text/html,<h1>hi</h1>')).toBeNull()
    expect(safePlaylistHttpsUrl('https://user:pass@open.spotify.com/track/123')).toBeNull()
    expect(safePlaylistHttpsUrl('https://open.spotify.com/has space')).toBeNull()
    expect(safePlaylistHttpsUrl(`https://example.com/${'a'.repeat(500)}`)).toBeNull()
    expect(safePlaylistHttpsUrl('')).toBeNull()
    expect(safePlaylistHttpsUrl(null)).toBeNull()
  })

  it('labels common music hosts cleanly without third-party embeds', () => {
    expect(playlistSourceLabel('https://open.spotify.com/track/abc').label).toBe('Spotify')
    expect(playlistSourceLabel('https://music.apple.com/album/x').label).toBe('Apple Music')
    expect(playlistSourceLabel('https://music.youtube.com/watch?v=1').label).toBe('YouTube Music')
    expect(playlistSourceLabel('https://youtu.be/abc').label).toBe('YouTube')
    expect(playlistSourceLabel('https://soundcloud.com/artist/track').label).toBe('SoundCloud')
    expect(playlistSourceLabel('https://www.example.com/song').label).toBe('example.com')
  })

  it('returns fallback vibe metadata for unknown vibes', () => {
    expect(vibeMetaFor('romantic').label).toBe('Romantic')
    expect(vibeMetaFor('unknown_vibe').id).toBe('other')
  })
})
