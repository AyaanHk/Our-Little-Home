import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { preferredName } from '../lib/names'
import { buildNotifications, parseNotificationPrefs } from '../lib/notifications'
import { PATHS } from '../lib/paths'
import { supabase } from '../lib/supabase'
import { Sheet } from './Sheet'

export function NotificationBell() {
  const { profile, other } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const names = useMemo(() => {
    const map: Record<string, string> = {}
    if (profile) map[profile.id] = preferredName(profile, 'You')
    if (other) map[other.id] = preferredName(other, 'Someone')
    return map
  }, [profile, other])

  const prefs = useMemo(() => parseNotificationPrefs(profile?.notification_prefs), [profile?.notification_prefs])

  const items = useMemo(() => {
    if (!profile) return []
    return buildNotifications(data, names, profile.id, profile.timezone, new Date(), prefs)
  }, [data, names, profile, prefs])

  const unreadCount = items.filter((i) => i.unread).length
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

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-soft relative !px-3"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
      >
        <span aria-hidden="true">🔔</span>
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-on-primary"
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
                className="btn-soft !min-h-[44px] !px-4 text-sm"
              >
                Mark feelings seen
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
              <p className="font-heading text-lg font-semibold">All quiet in our corner ☁️</p>
              <p className="mt-1 text-sm text-ink-soft">
                New hugs, letters, promises, voice notes, and selfies will show up right here.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {items.map((item) => (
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
                      </span>
                      <span className="block text-sm text-ink-soft">{item.subtitle}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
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
