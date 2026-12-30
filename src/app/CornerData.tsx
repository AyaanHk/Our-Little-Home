import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth, wasRecentLocalProfileWrite } from './AuthProvider'
import { loadCornerData, type CachedQuestion, type CornerData } from '../lib/cornerData'
import { dismissLocalNotification, parseNotificationPrefs } from '../lib/notifications'
import { badgeFor } from '../lib/surprises'
import { supabase } from '../lib/supabase'
import { msUntilNextLocalMidnight } from '../lib/time'
import { useToast } from './Toast'

interface Value {
  data: CornerData | null
  loading: boolean
  failed: boolean
  realtimeConnected: boolean
  realtimeTick: number
  tableTicks: Record<string, number>
  otherOnline: boolean
  partnerHoldingHands: boolean
  selfHoldingHands: boolean
  setHoldingHands: (holding: boolean) => void
  sendLiveEvent: (event: string, payload: Record<string, unknown>) => void
  subscribeLiveEvent: (event: string, handler: (payload: Record<string, unknown>) => void) => () => void
  refresh: () => Promise<void>
}

const Ctx = createContext<Value>({
  data: null,
  loading: false,
  failed: false,
  realtimeConnected: false,
  realtimeTick: 0,
  tableTicks: {},
  otherOnline: false,
  partnerHoldingHands: false,
  selfHoldingHands: false,
  setHoldingHands: () => undefined,
  sendLiveEvent: () => undefined,
  subscribeLiveEvent: () => () => undefined,
  refresh: async () => undefined,
})

export const FALLBACK_POLL_MS = 25_000
export const SAFETY_POLL_MS = 300_000
export const REALTIME_DEBOUNCE_MS = 400
const MAX_ARRIVAL_TIMER_MS = 24 * 60 * 60 * 1000

const REALTIME_TABLES = [
  'feelings',
  'selfies',
  'moods',
  'pet_state',
  'room_unlocks',
  'promises',
  'letters',
  'voice_notes',
  'events_feed',
  'notes',
  'gratitude_items',
  'question_answers',
  'weekly_reviews',
  'comfort_items',
  'profiles',
  'star_ledger',
  'capsules',
  'timeline_events',
  'corkboard_items',
  'quiz_questions',
  'quiz_answers',
  'this_or_that_pairs',
  'this_or_that_choices',
  'goals',
  'bucket_places',
  'adventure_ideas',
  'wishlist_items',
  'daily_surprises',
  'badges_earned',
  'module_seen',
  'goodnight_tucks',
  'playlist_items',
  'custom_feelings',
  'special_dates',
  'reactions',
  'photo_strips',
  'date_plans',
  'trivia_rounds',
  'wishlist_claims',
  'planted_surprises',
  'love_reasons',
  'little_vows',
  'doodles',
] as const

interface RealtimeChangePayload {
  eventType?: string
  old?: Record<string, unknown> | null
  new?: Record<string, unknown> | null
}

function dismissTagForChange(table: string, payload?: RealtimeChangePayload): string | null {
  if (!payload) return null
  const id =
    (typeof payload.old?.id === 'string' && payload.old.id) ||
    (typeof payload.new?.id === 'string' && payload.new.id) ||
    ''
  if (!id) return null
  if (table === 'notes' && (payload.eventType === 'DELETE' || (payload.eventType === 'UPDATE' && payload.new?.deleted_at != null))) {
    return `note-${id}`
  }
  if (table === 'promises' && payload.eventType === 'DELETE') {
    return `promise-${id}`
  }
  if (table === 'voice_notes' && payload.eventType === 'DELETE') {
    return `voice-${id}`
  }
  if (table === 'capsules' && payload.eventType === 'DELETE') {
    return `capsule-${id}`
  }
  if (
    table === 'timeline_events' &&
    (payload.eventType === 'DELETE' || (payload.eventType === 'UPDATE' && payload.new?.deleted_at != null))
  ) {
    return `timeline-${id}`
  }
  if (
    table === 'corkboard_items' &&
    (payload.eventType === 'DELETE' || (payload.eventType === 'UPDATE' && payload.new?.deleted_at != null))
  ) {
    return `corkboard-${id}`
  }
  if (table === 'goals' && payload.eventType === 'DELETE') {
    return `goal-${id}`
  }
  if (table === 'bucket_places' && payload.eventType === 'DELETE') {
    return `bucket-${id}`
  }
  if (table === 'adventure_ideas' && payload.eventType === 'DELETE') {
    return `adventure-${id}`
  }
  if (table === 'wishlist_items' && payload.eventType === 'DELETE') {
    return `wishlist-${id}`
  }
  return null
}

/** Loads shared app state in 1 RPC, subscribes to targeted Supabase Realtime + Presence, and falls back to gentle polling. */
export function CornerDataProvider({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const { show: showToast } = useToast()
  const profile = auth.profile
  const refreshAuthRef = useRef(auth.refresh)
  refreshAuthRef.current = auth.refresh
  const showToastRef = useRef(showToast)
  showToastRef.current = showToast
  const prefsRef = useRef(profile?.notification_prefs)
  prefsRef.current = profile?.notification_prefs

  const [data, setData] = useState<CornerData | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [realtimeTick, setRealtimeTick] = useState(0)
  const [tableTicks, setTableTicks] = useState<Record<string, number>>({})
  const [otherOnline, setOtherOnline] = useState(false)
  const [partnerHoldingHands, setPartnerHoldingHands] = useState(false)
  const [selfHoldingHands, setSelfHoldingHands] = useState(false)
  const meId = profile?.id
  const myRole = profile?.role ?? null
  const timeZone = profile?.timezone ?? 'UTC'

  const reqIdRef = useRef(0)
  const aliveRef = useRef(true)
  const questionCacheRef = useRef<CachedQuestion | null>(null)
  const connectedRef = useRef(false)
  const dirtyTablesRef = useRef<Set<string>>(new Set())
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const liveHandlersRef = useRef<Map<string, Set<(payload: Record<string, unknown>) => void>>>(new Map())

  const sendLiveEvent = useCallback(
    (event: string, payload: Record<string, unknown>) => {
      const ch = channelRef.current
      if (!ch || !meId) return
      void ch.send({
        type: 'broadcast',
        event: 'corner_event',
        payload: { ...payload, kind: event, userId: meId },
      })
    },
    [meId],
  )

  const subscribeLiveEvent = useCallback(
    (event: string, handler: (payload: Record<string, unknown>) => void) => {
      let set = liveHandlersRef.current.get(event)
      if (!set) {
        set = new Set()
        liveHandlersRef.current.set(event, set)
      }
      set.add(handler)
      return () => {
        const current = liveHandlersRef.current.get(event)
        if (!current) return
        current.delete(handler)
        if (current.size === 0) liveHandlersRef.current.delete(event)
      }
    },
    [],
  )
  const partnerHoldTimerRef = useRef<number | null>(null)
  const selfHoldingRef = useRef(false)
  const holdHeartbeatRef = useRef<number | null>(null)
  const otherIdRef = useRef<string | null>(auth.other?.id ?? null)
  otherIdRef.current = auth.other?.id ?? null

  const sendHoldBroadcast = useCallback(
    (holding: boolean) => {
      const ch = channelRef.current
      if (!ch || !meId || typeof ch.send !== 'function') return
      void ch.send({
        type: 'broadcast',
        event: 'hold_hands',
        payload: { userId: meId, holding },
      })
    },
    [meId],
  )

  const stopHoldHeartbeat = useCallback(() => {
    if (holdHeartbeatRef.current !== null) {
      window.clearInterval(holdHeartbeatRef.current)
      holdHeartbeatRef.current = null
    }
  }, [])

  const setHoldingHands = useCallback(
    (holding: boolean) => {
      selfHoldingRef.current = holding
      setSelfHoldingHands(holding)
      stopHoldHeartbeat()
      sendHoldBroadcast(holding)
      if (holding) {
        // C-03: resend every 4s while held so partner stays joined for holds of any length.
        holdHeartbeatRef.current = window.setInterval(() => {
          if (selfHoldingRef.current) {
            sendHoldBroadcast(true)
          } else {
            stopHoldHeartbeat()
          }
        }, 4_000)
      }
    },
    [sendHoldBroadcast, stopHoldHeartbeat],
  )

  useEffect(() => {
    // C-03: if partner arrives while we're already holding, notify them immediately.
    if (otherOnline && selfHoldingRef.current) {
      sendHoldBroadcast(true)
    }
    if (!otherOnline) {
      setPartnerHoldingHands(false)
      if (partnerHoldTimerRef.current !== null) {
        window.clearTimeout(partnerHoldTimerRef.current)
        partnerHoldTimerRef.current = null
      }
    }
  }, [otherOnline, sendHoldBroadcast])

  useEffect(() => {
    const releaseIfHolding = () => {
      if (selfHoldingRef.current) {
        setHoldingHands(false)
      }
    }
    const onVis = () => {
      if (document.visibilityState === 'hidden') releaseIfHolding()
    }
    window.addEventListener('pagehide', releaseIfHolding)
    window.addEventListener('blur', releaseIfHolding)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('pagehide', releaseIfHolding)
      window.removeEventListener('blur', releaseIfHolding)
      document.removeEventListener('visibilitychange', onVis)
      stopHoldHeartbeat()
      if (selfHoldingRef.current) {
        selfHoldingRef.current = false
        sendHoldBroadcast(false)
      }
    }
  }, [setHoldingHands, sendHoldBroadcast, stopHoldHeartbeat])

  useEffect(() => {
    questionCacheRef.current = null
    reqIdRef.current += 1
  }, [meId])

  const bumpTables = useCallback((tables?: Iterable<string>) => {
    setRealtimeTick((n) => n + 1)
    if (!tables) return
    const list = Array.from(tables)
    if (list.length === 0) return
    setTableTicks((prev) => {
      const next = { ...prev }
      for (const t of list) {
        next[t] = (next[t] ?? 0) + 1
      }
      return next
    })
  }, [])

  const refresh = useCallback(async () => {
    if (!meId) return
    const reqId = ++reqIdRef.current
    try {
      const next = await loadCornerData(meId, timeZone, new Date(), questionCacheRef.current, myRole)
      if (!aliveRef.current || reqId !== reqIdRef.current) return
      if (next.todayQuestionId) {
        questionCacheRef.current = { day: next.day, questionId: next.todayQuestionId }
      }
      setData(next)
      setFailed(false)
      setLoading(false)
    } catch {
      if (!aliveRef.current || reqId !== reqIdRef.current) return
      // Keep the latest valid data on screen if a transient refresh fails.
      setFailed(true)
      setLoading(false)
    }
  }, [meId, myRole, timeZone])

  // S12: Sync badges & room unlocks once per user per local day on app open.
  const syncedDay = data?.day
  const hasData = data !== null
  useEffect(() => {
    if (!meId || !hasData || !syncedDay) return
    const syncKey = `olc-rewards-synced|${meId}`
    try {
      if (localStorage.getItem(syncKey) === syncedDay) return
      localStorage.setItem(syncKey, syncedDay)
    } catch {
      return
    }
    const celebratedKey = `olc-celebrated-badges-v2|${meId}`
    void (async () => {
      try {
        const res = await supabase.rpc('sync_rewards')
        if (!aliveRef.current || res.error || !res.data || typeof res.data !== 'object') return
        const rawBadges = (res.data as { badges?: unknown }).badges
        if (!Array.isArray(rawBadges)) return
        const keys = rawBadges
          .map((b) => (b && typeof b === 'object' ? String((b as { badge_key?: unknown }).badge_key ?? '') : ''))
          .filter(Boolean)
        let prevRaw: string | null = null
        try {
          prevRaw = localStorage.getItem(celebratedKey)
        } catch {
          prevRaw = null
        }
        if (prevRaw === null) {
          // C-02: v2 key rescues badges previously silenced by the provider-order bug.
          try {
            localStorage.setItem(celebratedKey, JSON.stringify(keys))
          } catch {
            // ignore
          }
          if (keys.length > 0) {
            const titles = keys
              .map((k) => badgeFor(k))
              .filter(Boolean)
              .map((b) => `${b!.emoji} ${b!.title}`)
            const summary =
              titles.length <= 3
                ? titles.join(' · ')
                : `${titles.slice(0, 3).join(' · ')} +${titles.length - 3} more`
            showToastRef.current({
              message: `Look what we've earned so far: ${summary}`,
              durationMs: 7000,
            })
            void refresh()
          }
          return
        }
        let seenSet = new Set<string>()
        try {
          const parsed = JSON.parse(prevRaw)
          if (Array.isArray(parsed)) seenSet = new Set(parsed.filter((x): x is string => typeof x === 'string'))
        } catch {
          seenSet = new Set()
        }
        const newlyEarned = keys.filter((k) => !seenSet.has(k))
        if (newlyEarned.length > 0) {
          try {
            localStorage.setItem(celebratedKey, JSON.stringify(Array.from(new Set([...seenSet, ...keys]))))
          } catch {
            // ignore
          }
          const firstMeta = badgeFor(newlyEarned[0])
          showToastRef.current({
            message:
              newlyEarned.length === 1 && firstMeta
                ? `${firstMeta.emoji} New badge earned: ${firstMeta.title}!`
                : `🏅 ${newlyEarned.length} new badges earned together!`,
            durationMs: 6000,
          })
          void refresh()
        }
      } catch {
        // Non-blocking best-effort daily sync.
      }
    })()
  }, [meId, hasData, syncedDay, refresh])

  // S5: Refresh right after local midnight so "today" never sits stale.
  useEffect(() => {
    if (!meId) return
    const delay = msUntilNextLocalMidnight(timeZone)
    const id = window.setTimeout(() => {
      if (!aliveRef.current) return
      questionCacheRef.current = null
      bumpTables(REALTIME_TABLES)
      void refresh()
    }, delay)
    return () => window.clearTimeout(id)
  }, [meId, timeZone, data?.day, bumpTables, refresh])

  // S1: Schedule one exact timer for the earliest sealed letter or capsule due within 24h.
  useEffect(() => {
    if (!meId || !data) return
    const nowMs = Date.now()
    let earliestMs = Number.POSITIVE_INFINITY
    let dueTable: 'letters' | 'capsules' | null = null

    for (const l of data.upcomingLetters) {
      const ms = Date.parse(l.deliver_at)
      if (Number.isFinite(ms) && ms > nowMs && ms < earliestMs) {
        earliestMs = ms
        dueTable = 'letters'
      }
    }
    for (const c of data.upcomingCapsules) {
      const ms = Date.parse(c.unlock_at)
      if (Number.isFinite(ms) && ms > nowMs && ms < earliestMs) {
        earliestMs = ms
        dueTable = 'capsules'
      }
    }

    if (!dueTable || !Number.isFinite(earliestMs)) return
    const delayMs = earliestMs - nowMs + 1000
    if (delayMs > MAX_ARRIVAL_TIMER_MS) return

    const id = window.setTimeout(() => {
      if (!aliveRef.current) return
      bumpTables([dueTable])
      void refresh()
    }, Math.max(500, delayMs))

    return () => window.clearTimeout(id)
  }, [meId, data, bumpTables, refresh])

  useEffect(() => {
    aliveRef.current = true
    if (!meId) {
      setRealtimeConnected(false)
      setOtherOnline(false)
      connectedRef.current = false
      setLoading(false)
      return () => {
        aliveRef.current = false
      }
    }

    let timer: number | null = null
    let debounceTimer: number | null = null
    let authDebounceTimer: number | null = null

    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
    }
    const startTimer = () => {
      stopTimer()
      if (document.visibilityState === 'visible') {
        const ms = connectedRef.current ? SAFETY_POLL_MS : FALLBACK_POLL_MS
        timer = window.setInterval(() => {
          if (!aliveRef.current) return
          bumpTables(REALTIME_TABLES)
          void refresh()
        }, ms)
      }
    }

    const scheduleRealtimeRefresh = (changedTable?: string) => {
      if (changedTable) {
        dirtyTablesRef.current.add(changedTable)
      } else {
        for (const t of REALTIME_TABLES) dirtyTablesRef.current.add(t)
      }
      if (debounceTimer !== null) window.clearTimeout(debounceTimer)
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null
        if (!aliveRef.current) return
        const touched = Array.from(dirtyTablesRef.current)
        dirtyTablesRef.current.clear()
        bumpTables(touched)
        void refresh()
      }, REALTIME_DEBOUNCE_MS)
    }

    const scheduleAuthRefresh = () => {
      if (wasRecentLocalProfileWrite()) return
      if (typeof refreshAuthRef.current !== 'function') return
      if (authDebounceTimer !== null) window.clearTimeout(authDebounceTimer)
      authDebounceTimer = window.setTimeout(() => {
        authDebounceTimer = null
        if (!aliveRef.current) return
        if (typeof refreshAuthRef.current === 'function') {
          void refreshAuthRef.current()
        }
      }, REALTIME_DEBOUNCE_MS)
    }

    setLoading(true)
    void refresh()
    startTimer()

    let channel: ReturnType<typeof supabase.channel> | null = null
    try {
      let ch = supabase.channel('corner-live', {
        config: { private: true, presence: { key: meId } },
      })
      for (const table of REALTIME_TABLES) {
        ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, (payload?: RealtimeChangePayload) => {
          if (table === 'profiles') {
            scheduleAuthRefresh()
            return
          }
          const tag = dismissTagForChange(table, payload)
          if (tag && !parseNotificationPrefs(prefsRef.current).keepDeletedNotifications) {
            void dismissLocalNotification(tag)
          }
          if (table === 'events_feed' && payload?.new?.type === 'capsule_sealed') {
            scheduleRealtimeRefresh('capsules')
            return
          }
          scheduleRealtimeRefresh(table)
        })
      }
      const syncPresence = () => {
        if (!aliveRef.current || typeof ch.presenceState !== 'function') return
        const state = ch.presenceState() as Record<string, unknown[]>
        const keys = Object.keys(state).filter((k) => k && k !== meId && Array.isArray(state[k]) && state[k].length > 0)
        setOtherOnline(keys.length > 0)
      }
      ch = ch
        .on('presence', { event: 'sync' }, syncPresence)
        .on('presence', { event: 'join' }, syncPresence)
        .on('presence', { event: 'leave' }, syncPresence)
        .on('broadcast', { event: 'hold_hands' }, (msg?: { payload?: { userId?: string; holding?: boolean } }) => {
          if (!aliveRef.current) return
          const payload = msg?.payload
          if (!payload || !payload.userId || payload.userId === meId) return
          // C-04: validate sender matches the partner's user ID when known.
          if (otherIdRef.current && payload.userId !== otherIdRef.current) return
          const isHolding = Boolean(payload.holding)
          setPartnerHoldingHands(isHolding)
          if (partnerHoldTimerRef.current !== null) {
            window.clearTimeout(partnerHoldTimerRef.current)
            partnerHoldTimerRef.current = null
          }
          if (isHolding) {
            // C-03: auto-release 10s after the last heartbeat if sender disappears.
            partnerHoldTimerRef.current = window.setTimeout(() => {
              partnerHoldTimerRef.current = null
              if (aliveRef.current) setPartnerHoldingHands(false)
            }, 10_000)
          }
        })
        .on('broadcast', { event: 'corner_event' }, (msg?: { payload?: Record<string, unknown> }) => {
          if (!aliveRef.current) return
          const payload = msg?.payload
          if (!payload || typeof payload.userId !== 'string' || payload.userId === meId) return
          if (otherIdRef.current && payload.userId !== otherIdRef.current) return
          const kind = typeof payload.kind === 'string' ? payload.kind : ''
          if (!kind) return
          const handlers = liveHandlersRef.current.get(kind)
          if (handlers) {
            handlers.forEach((fn) => fn(payload))
          }
        })

      channel = ch.subscribe((status) => {
        if (!aliveRef.current) return
        const isUp = status === 'SUBSCRIBED'
        if (isUp && typeof ch.track === 'function') {
          void ch.track({ online_at: new Date().toISOString() })
        }
        if (connectedRef.current !== isUp) {
          connectedRef.current = isUp
          setRealtimeConnected(isUp)
          if (!isUp) {
            setOtherOnline(false)
            setPartnerHoldingHands(false)
          }
          startTimer()
        }
      })
      channelRef.current = channel
    } catch {
      connectedRef.current = false
      setRealtimeConnected(false)
      setOtherOnline(false)
    }

    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        stopTimer()
      } else if (document.visibilityState === 'visible') {
        scheduleRealtimeRefresh()
        startTimer()
      }
    }
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        scheduleRealtimeRefresh()
      }
    }
    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data && (ev.data as { type?: unknown }).type === 'olc-push-received') {
        scheduleRealtimeRefresh()
      }
    }

    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onWake)
    window.addEventListener('online', onWake)
    const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null
    sw?.addEventListener?.('message', onSwMessage)

    return () => {
      aliveRef.current = false
      stopTimer()
      if (debounceTimer !== null) window.clearTimeout(debounceTimer)
      if (authDebounceTimer !== null) window.clearTimeout(authDebounceTimer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('online', onWake)
      sw?.removeEventListener?.('message', onSwMessage)
      channelRef.current = null
      if (partnerHoldTimerRef.current !== null) {
        window.clearTimeout(partnerHoldTimerRef.current)
        partnerHoldTimerRef.current = null
      }
      if (channel) {
        if (typeof supabase.removeChannel === 'function') {
          void supabase.removeChannel(channel)
        } else if (typeof channel.unsubscribe === 'function') {
          void channel.unsubscribe()
        }
      }
    }
  }, [meId, refresh, bumpTables])

  const value = useMemo(
    () => ({
      data,
      loading,
      failed,
      realtimeConnected,
      realtimeTick,
      tableTicks,
      otherOnline,
      partnerHoldingHands,
      selfHoldingHands,
      setHoldingHands,
      sendLiveEvent,
      subscribeLiveEvent,
      refresh,
    }),
    [
      data,
      loading,
      failed,
      realtimeConnected,
      realtimeTick,
      tableTicks,
      otherOnline,
      partnerHoldingHands,
      selfHoldingHands,
      setHoldingHands,
      sendLiveEvent,
      subscribeLiveEvent,
      refresh,
    ],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCornerData(): Value {
  return useContext(Ctx)
}

/**
 * Runs `onReload` whenever any of the specified Postgres tables receives a Realtime update
 * (or on safety/fallback poll), without reloading when unrelated tables change.
 */
export function useRealtimeTables(tables: readonly string[], onReload: () => void | Promise<void>): void {
  const { tableTicks } = useCornerData()
  const onReloadRef = useRef(onReload)
  onReloadRef.current = onReload

  const sum = tables.reduce((acc, t) => acc + (tableTicks[t] ?? 0), 0)
  const prevRef = useRef(sum)

  useEffect(() => {
    if (sum > prevRef.current) {
      prevRef.current = sum
      void onReloadRef.current()
    } else {
      prevRef.current = sum
    }
  }, [sum])
}
