import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { saveMoodResult } from '../lib/moodApi'
import { moodFor } from '../lib/moods'
import { preferredName } from '../lib/names'
import { formatPushTitle, sendPushNotice } from '../lib/notifications'
import { makeUuid } from '../lib/id'
import {
  OFFLINE_QUEUE_EVENT,
  classifyOfflineError,
  clearOfflineQueue,
  countOfflineQueue,
  dataUrlToBlob,
  flushOfflineQueue,
  type OfflineExecOutcome,
  type OfflineQueueItem,
} from '../lib/offlineQueue'
import { PATHS } from '../lib/paths'
import { flowerOptionFor } from '../lib/reachOut'
import { supabase } from '../lib/supabase'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function safePastIso(iso: string): string | null {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  if (ms > Date.now()) return new Date().toISOString()
  return iso
}

async function executeOfflineItem(meId: string, senderName: string, item: OfflineQueueItem): Promise<OfflineExecOutcome> {
  const validId = UUID_RE.test(item.clientId) ? item.clientId : null

  if (item.kind === 'mood_orb') {
    const res = await saveMoodResult(meId, item.day, {
      orb_color: item.orb_color,
      orb_shape: item.orb_shape,
      ...(item.note !== undefined ? { note: item.note } : {}),
    })
    if (res.ok) {
      const def = moodFor(item.orb_color)
      void sendPushNotice({
        type: 'moodOrb',
        title: `${senderName} updated their mood orb ☁️`,
        body: def ? `Feeling ${def.label.toLowerCase()} today.` : 'Open Mood & Weather to check in.',
        url: PATHS.mood,
      })
      return 'ok'
    }
    return classifyOfflineError(res.error)
  }

  if (item.kind === 'note') {
    const writtenAt = safePastIso(item.createdAt)
    const { error } = await supabase.from('notes').insert({
      ...(validId ? { id: validId } : {}),
      author_id: meId,
      kind: item.noteKind,
      body: item.body,
      tag: item.noteKind === 'wish' ? (item.tag ?? 'tiny') : null,
      status: item.noteKind === 'wish' ? 'open' : null,
      is_draft: false,
      ...(writtenAt ? { created_at: writtenAt } : {}),
    })
    if (error) {
      return classifyOfflineError(error)
    }
    void sendPushNotice({
      type: 'notes',
      tag: validId ? `note-${validId}` : undefined,
      title: formatPushTitle(item.noteKind === 'wish' ? 'wish' : 'note', senderName),
      body: item.noteKind === 'wish' ? 'Open Daily Notes to read it together.' : 'Open Daily Notes to read it.',
      url: PATHS.addNote,
    })
    return 'ok'
  }

  if (item.kind === 'gratitude') {
    const { error } = await supabase.from('gratitude_items').insert({
      ...(validId ? { id: validId } : {}),
      author_id: meId,
      body: item.body,
      ...(item.gratitudeKind ? { kind: item.gratitudeKind } : {}),
    })
    if (error) {
      return classifyOfflineError(error)
    }
    void sendPushNotice({
      type: 'gratitude',
      title: `${senderName} dropped a note into the Gratitude Jar ✨`,
      body: 'Open Daily Notes to shake the jar.',
      url: '/daily-notes/gratitude-jar',
    })
    return 'ok'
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
    if (error) {
      return classifyOfflineError(error)
    }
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
    return 'ok'
  }

  if (item.kind === 'goal_water') {
    const { error } = await supabase.rpc('water_goal', {
      p_goal_id: item.goalId,
      ...(validId ? { p_request_id: validId } : {}),
    })
    return error ? classifyOfflineError(error) : 'ok'
  }

  if (item.kind === 'doodle') {
    const blob = dataUrlToBlob(item.dataUrl)
    if (!blob) return 'permanent'
    const id = validId ?? makeUuid()
    const path = `doodles/${meId}/${id}.png`
    const { error: upErr } = await supabase.storage.from('memories').upload(path, blob, {
      contentType: blob.type || 'image/png',
      upsert: true,
    })
    if (upErr) return classifyOfflineError(upErr)

    const { error: insErr } = await supabase.from('doodles').insert({
      id,
      title: item.title,
      photo_path: path,
    })
    if (insErr) {
      const outcome = classifyOfflineError(insErr)
      if (outcome === 'permanent') {
        void supabase.storage.from('memories').remove([path]).catch(() => undefined)
      }
      return outcome
    }
    return 'ok'
  }

  return 'permanent'
}

export function OfflineBanner() {
  const { profile, connectionDegraded, refresh: refreshAuth } = useAuth()
  const { refresh } = useCornerData()
  const toast = useToast()
  const meId = profile?.id ?? ''
  const senderName = preferredName(profile, 'Someone')

  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  )
  const [pending, setPending] = useState<number>(() => (meId ? countOfflineQueue(meId) : 0))
  const [syncing, setSyncing] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const syncPromiseRef = useRef<Promise<void> | null>(null)

  const syncNow = useCallback(async () => {
    if (!meId) return
    if (syncPromiseRef.current) return syncPromiseRef.current
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const queued = countOfflineQueue(meId)
    setPending(queued)
    if (queued === 0) return

    setSyncing(true)
    const task = (async () => {
      try {
        const res = await flushOfflineQueue(meId, (item) => executeOfflineItem(meId, senderName, item))
        setPending(res.remaining)
        if (res.remaining === 0) setConfirmDiscard(false)
        if (res.synced > 0) {
          toast.show({
            message: `Back online — synced ${res.synced} sweet update${res.synced === 1 ? '' : 's'} 💗`,
          })
          await refresh()
        }
        if (res.dropped > 0) {
          toast.show({
            message: `Cleared ${res.dropped} older update${res.dropped === 1 ? '' : 's'} that could no longer be saved ☁️`,
          })
        }
      } finally {
        setSyncing(false)
        syncPromiseRef.current = null
      }
    })()

    syncPromiseRef.current = task
    return task
  }, [meId, refresh, senderName, toast])

  // Sync automatically when the app opens while online.
  useEffect(() => {
    setPending(meId ? countOfflineQueue(meId) : 0)
    if (meId && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      void syncNow()
    }
  }, [meId, syncNow])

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
      const next = meId ? countOfflineQueue(meId) : 0
      setPending(next)
      if (next === 0) setConfirmDiscard(false)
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

  function handleDiscard() {
    if (!meId) return
    clearOfflineQueue(meId)
    setPending(0)
    setConfirmDiscard(false)
    toast.show({ message: 'Cleared waiting updates ☁️' })
  }

  if (online && pending === 0 && !connectionDegraded) return null

  return (
    <div role="status" aria-live="polite" className="offline-banner-pill mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="min-w-0 flex-1 font-semibold">
        {!online
          ? `You're offline — sweet updates are saved and will sync when you're back 💗${pending > 0 ? ` (${pending} waiting)` : ''}`
          : pending > 0
            ? `${pending} sweet update${pending === 1 ? '' : 's'} waiting to sync`
            : "Can't reach our corner right now — your screen and edits are safe 💗"}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {online && pending > 0 && !confirmDiscard && (
          <button
            type="button"
            disabled={syncing}
            onClick={() => void syncNow()}
            className="btn-soft !min-h-[44px] !px-3.5 text-xs"
          >
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        )}
        {online && pending === 0 && connectionDegraded && (
          <button
            type="button"
            onClick={() => {
              void refreshAuth()
              void refresh()
            }}
            className="btn-soft !min-h-[44px] !px-3.5 text-xs"
          >
            Reconnect
          </button>
        )}
        {pending > 0 &&
          (confirmDiscard ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold">Discard waiting?</span>
              <button
                type="button"
                onClick={handleDiscard}
                className="btn-primary !min-h-[44px] !px-3 text-xs"
              >
                Yes, discard
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="btn-soft !min-h-[44px] !px-3 text-xs"
              >
                Keep
              </button>
            </span>
          ) : (
            <button
              type="button"
              disabled={syncing}
              onClick={() => setConfirmDiscard(true)}
              className="btn-soft !min-h-[44px] !px-3 text-xs"
            >
              Discard
            </button>
          ))}
      </div>
    </div>
  )
}
