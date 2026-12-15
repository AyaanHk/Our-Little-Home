import { useEffect, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { SAVE_PROBLEM } from '../../lib/errors'
import {
  canPromptInstall,
  isStandalonePwa,
  parseNotificationPrefs,
  subscribeInstallPrompt,
  triggerInstallPrompt,
  urlBase64ToUint8Array,
  webPushSupport,
  type NotificationPrefs,
  type NotificationType,
} from '../../lib/notifications'
import { supabase } from '../../lib/supabase'

const TYPE_ITEMS: { key: NotificationType; label: string; hint: string }[] = [
  { key: 'feelings', label: 'Feelings & care packages', hint: 'Hugs, kisses, call-me taps, and care packages.' },
  { key: 'selfies', label: 'Show Up selfies', hint: 'Pending selfies to confirm and retake requests.' },
  { key: 'letters', label: 'Mailbox letters', hint: 'When a sealed letter is posted or arrives.' },
  { key: 'promises', label: 'Little promises', hint: 'New coupons and redeemed promises.' },
  { key: 'voiceNotes', label: 'Voice notes', hint: 'New audio notes left on your shelf.' },
  { key: 'questions', label: 'Daily question', hint: 'Gentle daily check-in reminders.' },
]

interface StoredPushSub {
  endpoint: string
  keys?: Record<string, string>
}

function readStoredSubs(raw: unknown): StoredPushSub[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (s): s is StoredPushSub => Boolean(s) && typeof s === 'object' && typeof (s as { endpoint?: unknown }).endpoint === 'string',
  )
}

export function NotificationsTab() {
  const { profile, refresh } = useAuth()
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => parseNotificationPrefs(profile?.notification_prefs))
  const [statusMsg, setStatusMsg] = useState('')
  const [pushMsg, setPushMsg] = useState('')
  const [pushActive, setPushActive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [installReady, setInstallReady] = useState(() => canPromptInstall())
  const [installMsg, setInstallMsg] = useState('')

  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim()
  const support = webPushSupport()
  const standalone = isStandalonePwa()

  const prefsJson = JSON.stringify(profile?.notification_prefs ?? null)
  useEffect(() => {
    setPrefs(parseNotificationPrefs(profile?.notification_prefs))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsJson])

  useEffect(() => {
    setInstallReady(canPromptInstall())
    return subscribeInstallPrompt(() => setInstallReady(canPromptInstall()))
  }, [])

  useEffect(() => {
    if (!support.supported || !vapidPublicKey) return
    let alive = true
    void (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration(`${import.meta.env.BASE_URL}sw.js`)
        const sub = await reg?.pushManager.getSubscription()
        if (alive) setPushActive(Boolean(sub))
      } catch {
        if (alive) setPushActive(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [support.supported, vapidPublicKey])

  if (!profile) return null

  async function savePrefs(next: NotificationPrefs) {
    if (!profile || busy) return
    const prev = prefs
    setPrefs(next)
    setBusy(true)
    setStatusMsg('')
    const { error } = await supabase
      .from('profiles')
      .update({ notification_prefs: next as unknown as Record<string, unknown> })
      .eq('id', profile.id)
    setBusy(false)
    if (error) {
      setPrefs(prev)
      setStatusMsg(SAVE_PROBLEM)
      return
    }
    setStatusMsg('Saved ☁️')
    await refresh()
  }

  async function enablePush() {
    if (!profile || !vapidPublicKey || pushBusy) return
    setPushBusy(true)
    setPushMsg('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setPushMsg('Notifications were not allowed in your browser settings.')
        setPushBusy(false)
        return
      }
      const swUrl = `${import.meta.env.BASE_URL}sw.js`
      const reg = await navigator.serviceWorker.register(swUrl)
      await navigator.serviceWorker.ready
      const existing = await reg.pushManager.getSubscription()
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        }))
      const subJson = sub.toJSON()
      if (!subJson.endpoint) throw new Error('Missing push endpoint')
      const current = readStoredSubs(profile.push_subscriptions)
      const deduped = [
        ...current.filter((s) => s.endpoint !== subJson.endpoint),
        { endpoint: subJson.endpoint, keys: subJson.keys },
      ]
      const { error } = await supabase
        .from('profiles')
        .update({ push_subscriptions: deduped })
        .eq('id', profile.id)
      if (error) {
        setPushMsg(SAVE_PROBLEM)
      } else {
        setPushActive(true)
        setPushMsg('Push notifications are on for this device 🔔')
        await refresh()
      }
    } catch {
      setPushMsg("Couldn't turn on push notifications on this device right now.")
    } finally {
      setPushBusy(false)
    }
  }

  async function disablePush() {
    if (!profile || pushBusy) return
    setPushBusy(true)
    setPushMsg('')
    try {
      const reg = await navigator.serviceWorker.getRegistration(`${import.meta.env.BASE_URL}sw.js`)
      const sub = await reg?.pushManager.getSubscription()
      const endpoint = sub?.endpoint
      if (sub) await sub.unsubscribe()
      if (endpoint) {
        const remaining = readStoredSubs(profile.push_subscriptions).filter((s) => s.endpoint !== endpoint)
        await supabase.from('profiles').update({ push_subscriptions: remaining }).eq('id', profile.id)
      }
      setPushActive(false)
      setPushMsg('Push notifications turned off for this device.')
      await refresh()
    } catch {
      setPushMsg(SAVE_PROBLEM)
    } finally {
      setPushBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <div>
          <h2 className="text-xl font-semibold">Notification preferences</h2>
          <p className="text-sm text-ink-soft">
            Choose what nudges you receive. Your in-app bell and live updates always stay ready.
          </p>
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 font-semibold">
          <input
            type="checkbox"
            checked={prefs.enabled}
            disabled={busy}
            onChange={(e) => void savePrefs({ ...prefs, enabled: e.target.checked })}
            className="h-5 w-5 accent-[var(--primary)]"
          />
          Enable notifications
        </label>

        <div className="flex flex-col gap-2 border-t border-line pt-3">
          {TYPE_ITEMS.map((item) => (
            <label
              key={item.key}
              className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1"
            >
              <input
                type="checkbox"
                checked={prefs[item.key]}
                disabled={busy || !prefs.enabled}
                onChange={(e) => void savePrefs({ ...prefs, [item.key]: e.target.checked })}
                className="mt-1 h-5 w-5 shrink-0 accent-[var(--primary)]"
              />
              <span>
                <span className="block text-sm font-semibold">{item.label}</span>
                <span className="block text-xs text-ink-soft">{item.hint}</span>
              </span>
            </label>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-3">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 font-semibold">
            <input
              type="checkbox"
              checked={prefs.quietHours.enabled}
              disabled={busy || !prefs.enabled}
              onChange={(e) =>
                void savePrefs({
                  ...prefs,
                  quietHours: { ...prefs.quietHours, enabled: e.target.checked },
                })
              }
              className="h-5 w-5 accent-[var(--primary)]"
            />
            Quiet hours (pause push while sleeping)
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Start
              <input
                type="time"
                className="field"
                disabled={busy || !prefs.enabled || !prefs.quietHours.enabled}
                value={prefs.quietHours.start}
                onChange={(e) =>
                  void savePrefs({
                    ...prefs,
                    quietHours: { ...prefs.quietHours, start: e.target.value },
                  })
                }
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              End
              <input
                type="time"
                className="field"
                disabled={busy || !prefs.enabled || !prefs.quietHours.enabled}
                value={prefs.quietHours.end}
                onChange={(e) =>
                  void savePrefs({
                    ...prefs,
                    quietHours: { ...prefs.quietHours, end: e.target.value },
                  })
                }
              />
            </label>
          </div>
          <p className="text-xs text-ink-soft">Uses your saved time zone ({profile.timezone}).</p>
        </div>

        <p role="status" aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">
          {statusMsg}
        </p>
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Phone push notifications</h2>
          {standalone && (
            <span className="rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
              Installed as an app ✨
            </span>
          )}
        </div>

        {!vapidPublicKey ? (
          <p className="text-sm text-ink-soft">
            In-app notifications and live updates are already working! Phone push notifications can be turned on once
            VAPID keys are added in your setup.
          </p>
        ) : !support.supported ? (
          <p className="text-sm text-ink-soft">
            {support.reason === 'ios-needs-install'
              ? 'On iPhone and iPad, push notifications work after adding Our Little Home to your Home Screen (iOS 16.4+) and opening it from there.'
              : 'This browser does not support Web Push notifications, so we will keep everything fresh in your in-app bell.'}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {pushActive ? (
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void disablePush()}
                className="btn-soft"
              >
                Turn off push on this device
              </button>
            ) : (
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void enablePush()}
                className="btn-primary"
              >
                Turn on push on this device 🔔
              </button>
            )}
          </div>
        )}

        {pushMsg && (
          <p role="status" aria-live="polite" className="text-sm text-ink-soft">
            {pushMsg}
          </p>
        )}
      </section>

      <section className="card flex flex-col gap-3">
        <button
          type="button"
          aria-expanded={guideOpen}
          onClick={() => setGuideOpen((v) => !v)}
          className="flex min-h-[44px] w-full items-center justify-between text-left font-heading text-lg font-semibold"
        >
          <span>📱 Add to Home Screen guide</span>
          <span aria-hidden="true">{guideOpen ? '▲' : '▼'}</span>
        </button>

        {installReady && !standalone && (
          <div className="flex flex-col gap-2 rounded-2xl bg-card2 p-3">
            <p className="text-sm font-semibold text-ink">Ready to install as an app on this device</p>
            <button
              type="button"
              onClick={() => {
                void triggerInstallPrompt().then((outcome) => {
                  if (outcome === 'accepted') setInstallMsg('Installing Our Little Home on your Home Screen ✨')
                })
              }}
              className="btn-primary self-start text-sm"
            >
              📲 Install Our Little Home
            </button>
          </div>
        )}
        {installMsg && (
          <p role="status" aria-live="polite" className="text-sm text-ink-soft">
            {installMsg}
          </p>
        )}

        {guideOpen && (
          <div className="flex flex-col gap-3 text-sm text-ink-soft">
            <div>
              <p className="font-semibold text-ink">iPhone &amp; iPad (Safari, iOS 16.4+)</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>Open Our Little Home in Safari (push notifications on iPhone require adding from Safari).</li>
                <li>Tap the Share button at the bottom of the screen.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
                <li>Open the app from your Home Screen icon, then return here to turn on push notifications.</li>
              </ol>
            </div>
            <div>
              <p className="font-semibold text-ink">Android — Samsung Internet</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>Open Our Little Home in Samsung Internet.</li>
                <li>Tap the install icon in the address bar if shown, or tap the menu icon (<strong>≡</strong>) in the bottom-right corner.</li>
                <li>Tap <strong>Add page to</strong> → <strong>Home screen</strong>, then tap <strong>Add</strong>.</li>
              </ol>
            </div>
            <div>
              <p className="font-semibold text-ink">Android — Chrome, Edge, Brave &amp; Firefox</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>Open Our Little Home in your browser and tap the menu button (<strong>⋮</strong> or <strong>≡</strong>).</li>
                <li>Scroll down and tap <strong>Install app</strong>, <strong>Add to Home screen</strong>, or <strong>Add to phone</strong>, then confirm.</li>
                <li><em>Note:</em> Do not tap the download arrow (⬇) at the top of Chrome&apos;s menu — that saves an offline <code>.mht</code> file instead of installing the app.</li>
              </ol>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
