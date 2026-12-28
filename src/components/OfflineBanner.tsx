import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { saveMood } from '../lib/moodApi'
import {
  countOfflineQueue,
  flushOfflineQueue,
  type OfflineQueueItem,
} from '../lib/offlineQueue'
import { supabase } from '../lib/supabase'

async function executeOfflineItem(meId: string, item: OfflineQueueItem): Promise<boolean> {
  if (item.kind === 'mood_orb') {
    return saveMood(meId, item.day, { orb_color: item.orb_color, orb_shape: item.orb_shape })
  }
  if (item.kind === 'mood_note') {
    return saveMood(meId, item.day, { note: item.note })
  }
  if (item.kind === 'note') {
    const { error } = await supabase.from('notes').insert({
      author_id: meId,
      kind: item.noteKind,
      body: item.body,
      tag: item.noteKind === 'wish' ? (item.tag ?? 'tiny') : null,
      status: item.noteKind === 'wish' ? 'open' : null,
      is_draft: false,
    })
    return !error
  }
  if (item.kind === 'gratitude') {
    const { error } = await supabase.from('gratitude_items').insert({
      author_id: meId,
      body: item.body,
    })
    return !error
  }
  if (item.kind === 'feeling') {
    const { error } = await supabase.from('feelings').insert({
      from_id: meId,
      to_id: item.to_id,
      type: item.feelingType,
      item: item.item ?? null,
      note: item.note ?? null,
    })
    return !error
  }
  if (item.kind === 'goal_water') {
    const { error } = await supabase.rpc('water_goal', { p_goal_id: item.goalId })
    return !error
  }
  return false
}

export function OfflineBanner() {
  const { profile } = useAuth()
  const { refresh } = useCornerData()
  const toast = useToast()
  const meId = profile?.id ?? ''

  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  )
  const [pending, setPending] = useState<number>(() => (meId ? countOfflineQueue(meId) : 0))
  const [syncing, setSyncing] = useState(false)

  const syncNow = useCallback(async () => {
    if (!meId || syncing) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const queued = countOfflineQueue(meId)
    setPending(queued)
    if (queued === 0) return
    setSyncing(true)
    try {
      const res = await flushOfflineQueue(meId, (item) => executeOfflineItem(meId, item))
      setPending(res.remaining)
      if (res.synced > 0) {
        toast.show({
          message: `Back online — synced ${res.synced} sweet update${res.synced === 1 ? '' : 's'} 💗`,
        })
        await refresh()
      }
    } finally {
      setSyncing(false)
    }
  }, [meId, refresh, syncing, toast])

  useEffect(() => {
    setPending(meId ? countOfflineQueue(meId) : 0)
  }, [meId])

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true)
      void syncNow()
    }
    const handleOffline = () => {
      setOnline(false)
      if (meId) setPending(countOfflineQueue(meId))
    }
    const handleFocus = () => {
      if (meId) setPending(countOfflineQueue(meId))
      if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
        void syncNow()
      }
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('focus', handleFocus)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('focus', handleFocus)
    }
  }, [meId, syncNow])

  if (online && pending === 0) return null

  return (
    <div role="status" aria-live="polite" className="offline-banner-pill mb-3 text-sm">
      <span className="font-semibold">
        {!online
          ? `You're offline — sweet updates are saved and will sync when you're back 💗${pending > 0 ? ` (${pending} waiting)` : ''}`
          : `${pending} sweet update${pending === 1 ? '' : 's'} waiting to sync`}
      </span>
      {online && pending > 0 && (
        <button
          type="button"
          disabled={syncing}
          onClick={() => void syncNow()}
          className="btn-soft !min-h-[36px] !px-3 text-xs"
        >
          {syncing ? 'Syncing…' : 'Sync now'}
        </button>
      )}
    </div>
  )
}
