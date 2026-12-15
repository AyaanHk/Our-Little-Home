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

const TYPE_ITEMS: { key: NotificationType; emoji: string; label: string; hint: string }[] = [
  { key: 'feelings', emoji: '🤗', label: 'Feelings & care packages', hint: 'Hugs, kisses, call-me taps, and care packages.' },
  { key: 'selfies', emoji: '📸', label: 'Show Up selfies & streaks', hint: 'Selfie posts, confirmations, retakes, and streak-at-risk reminders.' },
  { key: 'notes', emoji: '🌸', label: 'Daily notes & wishes', hint: 'Sweet things, shared wishes, Gratitude Jar, and weekly reviews.' },
  { key: 'mood', emoji: '🌤️', label: 'Mood & weather', hint: 'Mood orb, daily weather, and battery check-ins.' },
  { key: 'questions', emoji: '💭', label: 'Daily question', hint: 'When the other person answers today’s question.' },
  { key: 'letters', emoji: '💌', label: 'Mailbox letters', hint: 'When a sealed letter is posted or arrives.' },
  { key: 'promises', emoji: '🎟️', label: 'Little promises', hint: 'New coupons and redeemed promises.' },
  { key: 'voiceNotes', emoji: '🎙️', label: 'Voice notes', hint: 'New audio notes left on your shelf.' },
  { key: 'pet', emoji: '🐾', label: 'Biscuit & our room', hint: 'Pet snacks, playtime, and new room unlocks.' },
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

function CuteSwitch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="cute-switch"
    >
      <span className="cute-switch-track" aria-hidden="true">
        <span className="cute-switch-thumb" />
      </span>
    </button>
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
      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Notification preferences</h2>
          <p className="text-sm text-ink-soft">
            Choose what shows up in your bell and what pops up as a phone push notification.
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-card2 px-4 py-3">
          <div>
            <p className="font-heading text-base font-semibold text-ink">Enable notifications</p>
            <p className="text-xs text-ink-soft">Master switch for in-app bell &amp; phone alerts</p>
          </div>
          <CuteSwitch
            checked={prefs.enabled}
            disabled={busy}
            label="Enable notifications"
            onChange={(next) => void savePrefs({ ...prefs, enabled: next })}
          />
        </div>

        {!prefs.enabled ? (
          <p className="rounded-2xl bg-bg px-4 py-4 text-sm text-ink-soft">
            Notifications are paused 🌙 Turn on <strong>Enable notifications</strong> anytime to customize your alerts.
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-bg px-4 py-3">
              <div>
                <p className="font-heading text-base font-semibold text-ink">Enable push notifications</p>
                <p className="text-xs text-ink-soft">Allow lock-screen banners on your subscribed devices</p>
              </div>
              <CuteSwitch
                checked={prefs.pushEnabled}
                disabled={busy}
                label="Enable push notifications"
                onChange={(next) => void savePrefs({ ...prefs, pushEnabled: next })}
              />
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Customize each category
              </p>
              <ul className="flex flex-col gap-2">
                {TYPE_ITEMS.map((item) => {
                  const categoryOn = prefs[item.key]
                  const pushOn = prefs.push[item.key]
                  return (
                    <li
                      key={item.key}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-bg px-4 py-3"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span aria-hidden="true" className="mt-0.5 text-xl leading-none">
                          {item.emoji}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">{item.label}</p>
                          <p className="text-xs text-ink-soft">{item.hint}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {prefs.pushEnabled && categoryOn && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={pushOn}
                            aria-label={`Push notification for ${item.label}`}
                            disabled={busy}
                            onClick={() =>
                              void savePrefs({
                                ...prefs,
                                push: { ...prefs.push, [item.key]: !pushOn },
                              })
                            }
                            className="cute-push-pill"
                          >
                            <span className="cute-push-dot" aria-hidden="true" />
                            <span>Push {pushOn ? 'on' : 'off'}</span>
                          </button>
                        )}
                        <CuteSwitch
                          checked={categoryOn}
                          disabled={busy}
                          label={item.label}
                          onChange={(next) => void savePrefs({ ...prefs, [item.key]: next })}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>

            {prefs.pushEnabled && (
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-heading text-base font-semibold text-ink">Quiet hours</p>
                    <p className="text-xs text-ink-soft">
                      Pause phone push while sleeping ({profile.timezone})
                    </p>
                  </div>
                  <CuteSwitch
                    checked={prefs.quietHours.enabled}
                    disabled={busy}
                    label="Quiet hours"
                    onChange={(next) =>
                      void savePrefs({
                        ...prefs,
                        quietHours: { ...prefs.quietHours, enabled: next },
                      })
                    }
                  />
                </div>

                {prefs.quietHours.enabled && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-sm font-semibold">
                      Start
                      <input
                        type="time"
                        className="field"
                        disabled={busy}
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
                        disabled={busy}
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
                )}
              </div>
            )}
          </>
        )}

        <p role="status" aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">
          {statusMsg}
        </p>
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">This device</h2>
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
