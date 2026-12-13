import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { classifyAuthLoad } from '../lib/authStatus'
import { isConfigured, supabase } from '../lib/supabase'
import type { AppSettings, Profile } from '../lib/types'

type Status = 'loading' | 'unconfigured' | 'signed-out' | 'no-access' | 'connection-error' | 'ready'

interface AuthValue {
  status: Status
  profile: Profile | null
  /** The other person in the corner. */
  other: Profile | null
  settings: AppSettings | null
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(isConfigured ? 'loading' : 'unconfigured')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [other, setOther] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const sessionRef = useRef<Session | null>(null)
  const loadSeqRef = useRef(0)

  const load = useCallback(async (session: Session | null) => {
    const seq = ++loadSeqRef.current
    sessionRef.current = session
    if (!session) {
      setProfile(null)
      setOther(null)
      setSettings(null)
      setStatus('signed-out')
      return
    }

    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      const claimed = await supabase.rpc('claim_first_login', { tz })
      const [p, s] = await Promise.all([
        supabase.from('profiles').select('*'),
        supabase.from('app_settings').select('*').limit(1).maybeSingle(),
      ])
      if (seq !== loadSeqRef.current) return

      const people = (p.data ?? []) as Profile[]
      const me = people.find((row) => row.id === session.user.id)
      const outcome = classifyAuthLoad({
        claimedError: claimed.error,
        profilesError: p.error,
        hasProfile: Boolean(me),
      })

      if (outcome !== 'ready' || !me) {
        setProfile(null)
        setOther(null)
        setSettings(null)
        setStatus(outcome === 'no-access' ? 'no-access' : 'connection-error')
        return
      }

      setProfile(me)
      setOther(people.find((row) => row.id !== me.id) ?? null)
      setSettings((s.data as AppSettings | null) ?? null)
      setStatus('ready')
    } catch {
      if (seq !== loadSeqRef.current) return
      setProfile(null)
      setOther(null)
      setSettings(null)
      setStatus('connection-error')
    }
  }, [])

  useEffect(() => {
    if (!isConfigured) return
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return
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
        setStatus('connection-error')
        return
      }
    }
    await load(session)
  }, [load])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
  }, [])

  const value = useMemo(() => ({ status, profile, other, settings, refresh, signOut }), [status, profile, other, settings, refresh, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
