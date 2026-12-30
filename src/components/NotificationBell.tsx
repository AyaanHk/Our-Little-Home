import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { preferredName } from '../lib/names'
import {
  buildNotifications,
  getBellLastOpenedAt,
  isDeletableNotificationKey,
  parseNotificationPrefs,
  setBellLastOpenedAt,
  type AppNotification,
} from '../lib/notifications'
import { PATHS } from '../lib/paths'
import { biscuitEmptyCopy } from '../lib/reachOut'
import { supabase } from '../lib/supabase'
import { Sheet } from './Sheet'

const MAX_KEPT_NOTIFS = 20

function keptStorageKey(profileId: string): string {
  return `olc:kept-notifs:${profileId}`
}

function readKeptCache(profileId: string): AppNotification[] {
  try {
    const raw = window.localStorage.getItem(keptStorageKey(profileId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is AppNotification =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as AppNotification).key === 'string' &&
        typeof (item as AppNotification).title === 'string' &&
        typeof (item as AppNotification).to === 'string',
    )
  } catch {
    return []
  }
}

function writeKeptCache(profileId: string, list: AppNotification[]): void {
  try {
    window.localStorage.setItem(keptStorageKey(profileId), JSON.stringify(list.slice(0, MAX_KEPT_NOTIFS)))
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

function clearKeptCache(profileId: string): void {
  try {
    window.localStorage.removeItem(keptStorageKey(profileId))
  } catch {
    // Ignore storage errors.
  }
}

export function NotificationBell() {
  const { profile, other, settings } = useAuth()
  const { data, refresh } = useCornerData()
  const petName = data?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const { show } = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [lastOpenedAt, setLastOpenedAt] = useState<string | null>(() =>
    profile ? getBellLastOpenedAt(profile.id) : null,
  )
  const [keptCache, setKeptCache] = useState<AppNotification[]>(() =>
    profile ? readKeptCache(profile.id) : [],
  )

  const names = useMemo(() => {
    const map: Record<string, string> = {}
    if (profile) map[profile.id] = preferredName(profile, 'You')
    if (other) map[other.id] = preferredName(other, 'Someone')
    return map
  }, [profile, other])

  const profileId = profile?.id ?? ''
  const rawNotifPrefs = profile?.notification_prefs
  const prefs = useMemo(() => parseNotificationPrefs(rawNotifPrefs), [rawNotifPrefs])

  useEffect(() => {
    setLastOpenedAt(profileId ? getBellLastOpenedAt(profileId) : null)
  }, [profileId])

  const liveItems = useMemo(() => {
    if (!profile) return []
    const built = buildNotifications(data, names, profile.id, profile.timezone, new Date(), prefs)
    if (!lastOpenedAt) return built
    const seenMs = Date.parse(lastOpenedAt)
    if (!Number.isFinite(seenMs)) return built
    return built.map((item) => {
      if (!item.unread) return item
      // Notes & promises don't have a dedicated DB seen_at; treat them as read on this device once bell was opened after creation.
      if (item.key.startsWith('notif-promise-') && item.createdAt && Date.parse(item.createdAt) <= seenMs) {
        return { ...item, unread: false }
      }
      if (item.key.startsWith('notif-notes-')) {
        if (data?.latestPartnerNoteAt) {
          const latestMs = Date.parse(data.latestPartnerNoteAt)
          if (Number.isFinite(latestMs) && latestMs <= seenMs) {
            return { ...item, unread: false }
          }
        } else if (data?.day && lastOpenedAt.slice(0, 10) >= data.day) {
          return { ...item, unread: false }
        }
      }
      return item
    })
  }, [data, names, profile, prefs, lastOpenedAt])

  const deletableLive = useMemo(
    () =>
      liveItems
        .filter((item) => isDeletableNotificationKey(item.key))
        .map((item) => ({
          ...item,
          key: item.key.startsWith('notif-notes-') ? `notif-notes-${data?.day ?? 'today'}` : item.key,
        })),
    [liveItems, data?.day],
  )

  useEffect(() => {
    if (!profileId) return
    if (!prefs.keepDeletedNotifications) {
      clearKeptCache(profileId)
      setKeptCache((prev) => (prev.length === 0 ? prev : []))
      return
    }
    setKeptCache((prev) => {
      const base = prev.length > 0 ? prev : readKeptCache(profileId)
      const byKey = new Map<string, AppNotification>()
      for (const item of deletableLive) {
        byKey.set(item.key, item)
      }
      for (const item of base) {
        if (!byKey.has(item.key)) byKey.set(item.key, item)
      }
      const next = Array.from(byKey.values()).slice(0, MAX_KEPT_NOTIFS)
      if (JSON.stringify(prev) === JSON.stringify(next)) return prev
      writeKeptCache(profileId, next)
      return next
    })
  }, [profileId, prefs.keepDeletedNotifications, deletableLive])

  const removedKeptItems = useMemo(() => {
    if (!prefs.enabled || !prefs.keepDeletedNotifications) return []
    const liveKeys = new Set(
      liveItems.map((i) => (i.key.startsWith('notif-notes-') ? `notif-notes-${data?.day ?? 'today'}` : i.key)),
    )
    return keptCache
      .filter((item) => {
        if (liveKeys.has(item.key)) return false
        if (item.key.startsWith('notif-notes-') && (data?.recentNotes ?? 0) > 0) return false
        return true
      })
      .map((item) => ({ ...item, unread: false }))
  }, [prefs.enabled, prefs.keepDeletedNotifications, liveItems, keptCache, data?.day, data?.recentNotes])

  const items = useMemo(() => [...liveItems, ...removedKeptItems], [liveItems, removedKeptItems])
  const removedKeySet = useMemo(() => new Set(removedKeptItems.map((i) => i.key)), [removedKeptItems])

  const unreadCount = liveItems.filter((i) => i.unread).length
  const unseenFeelingsCount = (data?.feelingsUnseen ?? 0) + (data?.carePackagesUnseen ?? 0)

  if (!profile) return null

  async function markFeelingsSeen() {
    if (!profile || busy) return
    setBusy(true)
    const { error } = await supabase
      .from('feelings')
      .update({ seen_at: new Date().toISOString() })
      .eq('to_id', profile.id)
      .is('seen_at', null)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: 'Feelings marked seen ☁️' })
    await refresh()
  }

  function clearRemovedKept() {
    if (!profile) return
    const liveDeletable = liveItems
      .filter((item) => isDeletableNotificationKey(item.key))
      .map((item) => ({
        ...item,
        key: item.key.startsWith('notif-notes-') ? `notif-notes-${data?.day ?? 'today'}` : item.key,
      }))
    writeKeptCache(profile.id, liveDeletable)
    setKeptCache(liveDeletable)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true)
          const nowIso = new Date().toISOString()
          setBellLastOpenedAt(profile.id, nowIso)
          setLastOpenedAt(nowIso)
          void refresh()
        }}
        className="btn top-icon-btn relative !min-w-[44px] !px-3"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
      >
        <span aria-hidden="true">🔔</span>
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-on-primary"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Notifications">
        <div className="flex flex-col gap-3">
          {unseenFeelingsCount > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-card2 px-3 py-2">
              <span className="text-sm font-semibold">
                {unseenFeelingsCount} unseen {unseenFeelingsCount === 1 ? 'feeling' : 'feelings'}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void markFeelingsSeen()}
                className="btn-quiet !min-h-[44px] !px-4 text-sm"
              >
                Mark feelings seen
              </button>
            </div>
          )}

          {removedKeptItems.length > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-card2 px-3 py-2">
              <span className="text-xs font-semibold text-ink-soft">
                Keeping {removedKeptItems.length} {removedKeptItems.length === 1 ? 'alert' : 'alerts'} from deleted items
              </span>
              <button
                type="button"
                onClick={clearRemovedKept}
                className="btn-quiet !min-h-[44px] !px-3 text-xs"
              >
                Clear removed
              </button>
            </div>
          )}

          {!prefs.enabled ? (
            <div className="rounded-2xl bg-bg px-4 py-8 text-center">
              <p className="font-heading text-lg font-semibold">Notifications are paused 🌙</p>
              <p className="mt-1 text-sm text-ink-soft">
                Turn them back on in Notification settings anytime.
              </p>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl bg-bg px-4 py-8 text-center">
              <p className="font-heading text-lg font-semibold">
                {biscuitEmptyCopy('bell', Number((data?.day ?? '0').slice(-2)) || 0, petName)}
              </p>
              <p className="mt-1 text-sm text-ink-soft">
                New hugs, letters, promises, voice notes, and selfies will show up right here.
              </p>
            </div>
          ) : (
            (() => {
              const renderItem = (item: AppNotification) => {
                const isRemoved = removedKeySet.has(item.key)
                return (
                  <li key={item.key}>
                    <Link
                      to={item.to}
                      onClick={() => setOpen(false)}
                      className={`flex min-h-[56px] items-start gap-3 rounded-2xl px-3 py-3 transition-transform active:scale-[0.99] ${
                        item.unread ? 'bg-card2' : 'bg-bg'
                      }`}
                    >
                      <span aria-hidden="true" className="mt-0.5 text-xl leading-none">
                        {item.emoji}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="font-semibold text-ink">{item.title}</span>
                          {item.unread && (
                            <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-on-primary">
                              New
                            </span>
                          )}
                          {isRemoved && (
                            <span className="rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-ink-soft">
                              Removed
                            </span>
                          )}
                        </span>
                        <span className="block text-sm text-ink-soft">{item.subtitle}</span>
                      </span>
                    </Link>
                  </li>
                )
              }
              const forYou = items.filter((i) => i.unread)
              const waiting = items.filter(
                (i) => !i.unread && (i.key.includes('promise') || i.key.includes('selfie') || i.key.includes('letter')),
              )
              const earlier = items.filter(
                (i) => !i.unread && !(i.key.includes('promise') || i.key.includes('selfie') || i.key.includes('letter')),
              )
              return (
                <div className="flex flex-col gap-3">
                  {forYou.length > 0 && (
                    <div>
                      <p className="mb-1.5 px-1 text-xs font-bold uppercase tracking-wide text-ink-soft">For you</p>
                      <ul className="flex flex-col gap-2">{forYou.map(renderItem)}</ul>
                    </div>
                  )}
                  {waiting.length > 0 && (
                    <div>
                      <p className="mb-1.5 px-1 text-xs font-bold uppercase tracking-wide text-ink-soft">Waiting for you</p>
                      <ul className="flex flex-col gap-2">{waiting.map(renderItem)}</ul>
                    </div>
                  )}
                  {earlier.length > 0 && (
                    <div>
                      <p className="mb-1.5 px-1 text-xs font-bold uppercase tracking-wide text-ink-soft">Earlier</p>
                      <ul className="flex flex-col gap-2">{earlier.map(renderItem)}</ul>
                    </div>
                  )}
                </div>
              )
            })()
          )}

          <div className="border-t border-line pt-3">
            <Link
              to={PATHS.notifications}
              onClick={() => setOpen(false)}
              className="btn-soft w-full text-sm"
            >
              ⚙️ Notification settings
            </Link>
          </div>
        </div>
      </Sheet>
    </>
  )
}
