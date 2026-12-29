import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AVATAR_URL_TTL_MS = 50 * 60 * 1000
const avatarUrlCache = new Map<string, { url: string; exp: number }>()

export function isAvatarPhotoPath(avatar: string | null | undefined): boolean {
  return typeof avatar === 'string' && avatar.startsWith('avatars/')
}

interface AvatarProps {
  name: string
  role: 'a' | 'b'
  avatar?: string | null
  size?: number
  done?: boolean
  /** True when we can't see yet whether this person has done it. */
  unknown?: boolean
}

/** A circle avatar supporting a compressed uploaded photo, emoji, or uppercase initial. */
export function Avatar({ name, role, avatar = null, size = 28, done = false, unknown = false }: AvatarProps) {
  const isPhoto = isAvatarPhotoPath(avatar)
  const cached = isPhoto && avatar ? avatarUrlCache.get(avatar) : undefined
  const [photoUrl, setPhotoUrl] = useState<string | null>(cached && cached.exp > Date.now() ? cached.url : null)

  useEffect(() => {
    if (!isPhoto || !avatar) {
      setPhotoUrl(null)
      return
    }
    const hit = avatarUrlCache.get(avatar)
    if (hit && hit.exp > Date.now()) {
      setPhotoUrl(hit.url)
      return
    }
    let alive = true
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from('memories').createSignedUrl(avatar, 3600)
        if (!alive || error || !data?.signedUrl) return
        avatarUrlCache.set(avatar, { url: data.signedUrl, exp: Date.now() + AVATAR_URL_TTL_MS })
        setPhotoUrl(data.signedUrl)
      } catch {
        // Fall back quietly to initial.
      }
    })()
    return () => {
      alive = false
    }
  }, [avatar, isPhoto])

  const emoji = !isPhoto && avatar && avatar.trim() ? avatar.trim() : null

  return (
    <span
      aria-hidden="true"
      className={`avatar-circle relative inline-flex shrink-0 items-center justify-center rounded-full font-heading font-semibold ${role === 'a' ? 'avatar-role-a' : 'avatar-role-b'} ${unknown ? 'border-2 border-dashed border-line' : ''} ${!done && !unknown ? 'avatar-pending' : ''}`}
      style={{ width: size, height: size, fontSize: size * (emoji ? 0.56 : 0.46) }}
    >
      {photoUrl ? (
        <img src={photoUrl} alt="" className="h-full w-full rounded-full object-cover" />
      ) : emoji ? (
        emoji
      ) : (
        name.trim().charAt(0).toUpperCase() || '?'
      )}
      {done && (
        <span
          className={`absolute -bottom-1 -right-1 flex items-center justify-center rounded-full bg-primary leading-none text-on-primary ${
            size < 28 ? 'h-3 w-3 text-[8px]' : 'h-4 w-4 text-[10px]'
          }`}
        >
          ✓
        </span>
      )}
    </span>
  )
}
