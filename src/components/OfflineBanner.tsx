import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { saveMood } from '../lib/moodApi'
import { moodFor } from '../lib/moods'
import { preferredName } from '../lib/names'
import { formatPushTitle, sendPushNotice } from '../lib/notifications'
import {
  OFFLINE_QUEUE_EVENT,
  countOfflineQueue,
  flushOfflineQueue,
  type OfflineQueueItem,
} from '../lib/offlineQueue'
import { PATHS } from '../lib/paths'
import { flowerOptionFor } from '../lib/reachOut'
import { supabase } from '../lib/supabase'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isDuplicateError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  return err.code === '23505' || /duplicate key/i.test(err.message ?? '')
}

async function executeOfflineItem(meId: string, senderName: string, item: OfflineQueueItem): Promise<boolean> {
  const validId = UUID_RE.test(item.clientId) ? item.clientId : null

  if (item.kind === 'mood_orb') {
    const ok = await saveMood(meId, item.day, {
      orb_color: item.orb_color,
      orb_shape: item.orb_shape,
      ...(item.note !== undefined ? { note: item.note } : {}),
    })
    if (ok) {
      const def = moodFor(item.orb_color)
      void sendPushNotice({
        type: 'moodOrb',
        title: `${senderName} updated their mood orb ☁️`,
        body: def ? `Feeling ${def.label.toLowerCase()} today.` : 'Open Mood & Weather to check in.',
        url: PATHS.mood,
      })
    }
    return ok
  }

  if (item.kind === 'mood_note') {
    return saveMood(meId, item.day, { note: item.note })
  }

  if (item.kind === 'note') {
    const { error } = await supabase.from('notes').insert({
      ...(validId ? { id: validId } : {}),
      author_id: meId,
      kind: item.noteKind,
      body: item.body,
      tag: item.noteKind === 'wish' ? (item.tag ?? 'tiny') : null,
      status: item.noteKind === 'wish' ? 'open' : null,
      is_draft: false,
    })
    if (isDuplicateError(error)) return true
    if (error) return false
    void sendPushNotice({
      type: 'notes',
      tag: validId ? `note-${validId}` : undefined,
      title: formatPushTitle(item.noteKind === 'wish' ? 'wish' : 'note', senderName),
      body: item.noteKind === 'wish' ? 'Open Daily Notes to read it together.' : 'Open Daily Notes to read it.',
      url: PATHS.addNote,
    })
    return true
  }

  if (item.kind === 'gratitude') {
    const { error } = await supabase.from('gratitude_items').insert({
      ...(validId ? { id: validId } : {}),
      author_id: meId,
      body: item.body,
      ...(item.gratitudeKind ? { kind: item.gratitudeKind } : {}),
    })
    if (isDuplicateError(error)) return true
    if (error) return false
    void sendPushNotice({
      type: 'gratitude',
      title: `${senderName} dropped a note into the Gratitude Jar ✨`,
      body: 'Open Daily Notes to shake the jar.',
      url: '/daily-notes/gratitude-jar',
    })
    return true
  }

  if (item.kind === 'feeling') {
    const { error } = await supabase.from('feelings').insert({
      ...(validId ? { id: validId } : {}),
      from_id: meId,
      to_id: item.to_id,
      type: item.feelingType,
      item: item.item ?? null,
      note: item.note ?? null,
    })
    if (isDuplicateError(error)) return true
    if (error) return false
    const flower = item.feelingType === 'flower' ? flowerOptionFor(item.item ?? null) : null
    const bigHug = item.item === 'big-hug'
    void sendPushNotice({
      type: 'feelings',
      title: flower
        ? formatPushTitle('flower', senderName, flower.emoji)
        : formatPushTitle(bigHug ? 'big-hug' : 'feeling', senderName),
      body: 'Open Reach Out to feel the warmth.',
      url: PATHS.sendFeeling,
    })
    return true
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
  const senderName = preferredName(profile, 'Someone')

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
      const res = await flushOfflineQueue(meId, (item) => executeOfflineItem(meId, senderName, item))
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
  }, [meId, refresh, senderName, syncing, toast])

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
    const handleQueueChange = () => {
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
    window.addEventListener(OFFLINE_QUEUE_EVENT, handleQueueChange)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener(OFFLINE_QUEUE_EVENT, handleQueueChange)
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
