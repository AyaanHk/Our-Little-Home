import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { classifyAuthLoad } from '../lib/authStatus'
import { isConfigured, supabase } from '../lib/supabase'
import type { AppSettings, Profile } from '../lib/types'
import { clearOfflineCache } from '../lib/offlineCache'
import { clearAllUserDrafts } from '../lib/useDraft'
import { clearVoiceDraft } from '../lib/voiceDraftStore'

type Status = 'loading' | 'unconfigured' | 'signed-out' | 'no-access' | 'connection-error' | 'ready'

interface AuthValue {
  status: Status
  profile: Profile | null
  /** The other person in the corner. */
  other: Profile | null
  settings: AppSettings | null
  /** True when we kept a loaded/cached profile alive after a temporary refresh failure. */
  connectionDegraded: boolean
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

interface CachedAuthState {
  profile: Profile
  other: Profile | null
  settings: AppSettings | null
  cachedAt: string
}

const AUTH_CACHE_PREFIX = 'olc-auth-cache|'

function sanitizeProfile(p: Profile): Profile {
  const copy = { ...p } as Profile & { push_subscriptions?: unknown }
  delete copy.push_subscriptions
  return copy
}

function writeAuthCache(userId: string, profile: Profile, other: Profile | null, settings: AppSettings | null): void {
  if (typeof localStorage === 'undefined') return
  try {
    const payload: CachedAuthState = {
      profile: sanitizeProfile(profile),
      other: other ? sanitizeProfile(other) : null,
      settings,
      cachedAt: new Date().toISOString(),
    }
    localStorage.setItem(`${AUTH_CACHE_PREFIX}${userId}`, JSON.stringify(payload))
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

function readAuthCache(userId: string): CachedAuthState | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(`${AUTH_CACHE_PREFIX}${userId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CachedAuthState> | null
    if (!parsed?.profile || parsed.profile.id !== userId) return null
    return {
      profile: parsed.profile,
      other: parsed.other ?? null,
      settings: parsed.settings ?? null,
      cachedAt: typeof parsed.cachedAt === 'string' ? parsed.cachedAt : '',
    }
  } catch {
    return null
  }
}

function clearAuthCache(userId?: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    if (userId) {
      localStorage.removeItem(`${AUTH_CACHE_PREFIX}${userId}`)
      return
    }
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)
      if (k && k.startsWith(AUTH_CACHE_PREFIX)) keys.push(k)
    }
    for (const k of keys) localStorage.removeItem(k)
  } catch {
    // Ignore storage errors.
  }
}

const AuthContext = createContext<AuthValue | null>(null)

let lastLocalProfileWriteMs = 0

/** Records that this client just wrote to `profiles` so Realtime self-echoes don't trigger redundant refreshes. */
export function markLocalProfileWrite(): void {
  lastLocalProfileWriteMs = Date.now()
}

export function wasRecentLocalProfileWrite(windowMs = 2000): boolean {
  return Date.now() - lastLocalProfileWriteMs < windowMs
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(isConfigured ? 'loading' : 'unconfigured')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [other, setOther] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [connectionDegraded, setConnectionDegraded] = useState(false)
  const sessionRef = useRef<Session | null>(null)
  const loadSeqRef = useRef(0)
  const readyUserIdRef = useRef<string | null>(null)
  const claimedUserIdRef = useRef<string | null>(null)
  const claimInFlightRef = useRef<{
    userId: string
    promise: Promise<{ error: { code?: string | null; message?: string | null } | null }>
  } | null>(null)

  const load = useCallback(async (session: Session | null) => {
    const seq = ++loadSeqRef.current
    sessionRef.current = session
    if (!session) {
      clearAuthCache()
      readyUserIdRef.current = null
      claimedUserIdRef.current = null
      claimInFlightRef.current = null
      setProfile(null)
      setOther(null)
      setSettings(null)
      setConnectionDegraded(false)
      setStatus('signed-out')
      return
    }

    if (readyUserIdRef.current && readyUserIdRef.current !== session.user.id) {
      readyUserIdRef.current = null
    }

    const handleConnectionFailure = () => {
      if (readyUserIdRef.current === session.user.id) {
        setConnectionDegraded(true)
        setStatus('ready')
        return
      }
      const cached = readAuthCache(session.user.id)
      if (cached) {
        readyUserIdRef.current = session.user.id
        setProfile(cached.profile)
        setOther(cached.other)
        setSettings(cached.settings)
        setConnectionDegraded(true)
        setStatus('ready')
        return
      }
      setProfile(null)
      setOther(null)
      setSettings(null)
      setConnectionDegraded(false)
      setStatus('connection-error')
    }

    try {
      let claimedError: { code?: string | null; message?: string | null } | null = null
      if (claimedUserIdRef.current !== session.user.id) {
        let inFlight = claimInFlightRef.current
        if (!inFlight || inFlight.userId !== session.user.id) {
          const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
          const promise = Promise.resolve(supabase.rpc('claim_first_login', { tz })).then((res) => ({
            error: res.error ?? null,
          }))
          inFlight = { userId: session.user.id, promise }
          claimInFlightRef.current = inFlight
        }
        try {
          const claimed = await inFlight.promise
          claimedError = claimed.error
          if (!claimedError) {
            claimedUserIdRef.current = session.user.id
          }
        } finally {
          if (claimInFlightRef.current === inFlight) {
            claimInFlightRef.current = null
          }
        }
      }

      const [p, s] = await Promise.all([
        supabase.from('profiles').select('*'),
        supabase.from('app_settings').select('*').limit(1).maybeSingle(),
      ])
      if (seq !== loadSeqRef.current) return

      const people = (p.data ?? []) as Profile[]
      const me = people.find((row) => row.id === session.user.id)
      const outcome = classifyAuthLoad({
        claimedError,
        profilesError: p.error,
        hasProfile: Boolean(me),
      })

      if (outcome === 'no-access') {
        clearAuthCache(session.user.id)
        readyUserIdRef.current = null
        setProfile(null)
        setOther(null)
        setSettings(null)
        setConnectionDegraded(false)
        setStatus('no-access')
        return
      }

      if (outcome !== 'ready' || !me) {
        handleConnectionFailure()
        return
      }

      const nextOther = people.find((row) => row.id !== me.id) ?? null
      const nextSettings = (s.data as AppSettings | null) ?? null
      readyUserIdRef.current = me.id
      writeAuthCache(me.id, me, nextOther, nextSettings)
      setProfile(me)
      setOther(nextOther)
      setSettings(nextSettings)
      // N-11: apply text scale preference right away
      if (typeof document !== 'undefined') {
        const scale = (me as Profile & { text_scale?: string }).text_scale
        document.documentElement.dataset.textScale =
          scale === 'large' || scale === 'largest' ? scale : 'normal'
      }
      setConnectionDegraded(false)
      setStatus('ready')
    } catch {
      if (seq !== loadSeqRef.current) return
      handleConnectionFailure()
    }
  }, [])

  useEffect(() => {
    if (!isConfigured) return
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return
      if (event === 'SIGNED_IN' && session?.user?.id && readyUserIdRef.current === session.user.id) return
      // Deferred on purpose: calling Supabase directly inside this callback can deadlock the auth lock.
      setTimeout(() => void load(session), 0)
    })
    return () => data.subscription.unsubscribe()
  }, [load])

  const refresh = useCallback(async () => {
    let session = sessionRef.current
    if (!session) {
      try {
        const { data } = await supabase.auth.getSession()
        session = data.session
      } catch {
        if (readyUserIdRef.current) {
          setConnectionDegraded(true)
        } else {
          setStatus('connection-error')
        }
        return
      }
    }
    await load(session)
  }, [load])

  const signOut = useCallback(async () => {
    const uid = sessionRef.current?.user?.id ?? readyUserIdRef.current
    // Best-effort unsubscribe this device's push subscription before signing out locally (S14).
    if (uid && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.getRegistration?.(`${import.meta.env.BASE_URL}sw.js`) ?? Promise.resolve(undefined),
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500)),
        ])
        const sub = await reg?.pushManager?.getSubscription?.()
        if (sub) {
          const endpoint = sub.endpoint
          try {
            await sub.unsubscribe()
          } catch {
            // ignore unsubscribe errors
          }
          if (endpoint) {
            try {
              await supabase.from('push_subscriptions').delete().eq('user_id', uid).eq('endpoint', endpoint)
            } catch {
              // ignore offline delete errors
            }
          }
        }
      } catch {
        // Never block sign-out on push cleanup errors.
      }
    }
    if (uid) {
      try {
        localStorage.removeItem(`olc-note-draft|${uid}`)
      } catch {
        // ignore storage errors
      }
      clearAllUserDrafts(uid)
      void clearVoiceDraft(uid)
    }
    void clearOfflineCache()
    clearAuthCache()
    readyUserIdRef.current = null
    await supabase.auth.signOut({ scope: 'local' })
  }, [])

  const value = useMemo(
    () => ({ status, profile, other, settings, connectionDegraded, refresh, signOut }),
    [status, profile, other, settings, connectionDegraded, refresh, signOut],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
