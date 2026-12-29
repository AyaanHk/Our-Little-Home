import { useEffect, useRef, useState } from 'react'
import { markLocalProfileWrite, useAuth } from '../../app/AuthProvider'
import { DEFAULT_SITE_NAME } from '../../lib/brand'
import { SAVE_PROBLEM } from '../../lib/errors'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { getSoftSoundsEnabled, playSoftSound, setSoftSoundsEnabled } from '../../lib/sound'
import {
  NOTIFICATION_MODULES,
  canPromptInstall,
  isStandalonePwa,
  parseNotificationPrefs,
  subscribeInstallPrompt,
  triggerInstallPrompt,
  urlBase64ToUint8Array,
  webPushSupport,
  type NotificationModuleDef,
  type NotificationModuleId,
  type NotificationPrefs,
  type NotificationType,
} from '../../lib/notifications'
import { supabase } from '../../lib/supabase'

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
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

function ChevronIcon({ up }: { up?: boolean }) {
  return (
    <span className="notif-chevron-pill" aria-hidden="true">
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        className={`transition-transform duration-200 ${up ? 'rotate-180' : ''}`}
      >
        <path
          d="M3.5 6L8 10.5L12.5 6"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

const NO_OP_PUSH_TYPES = new Set<NotificationType>(['streaks', 'room', 'trivia', 'unlockables', 'badges'])

export function NotificationsTab() {
  const { profile, refresh } = useAuth()
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => parseNotificationPrefs(profile?.notification_prefs))
  const [quietStart, setQuietStart] = useState(() => parseNotificationPrefs(profile?.notification_prefs).quietHours.start)
  const [quietEnd, setQuietEnd] = useState(() => parseNotificationPrefs(profile?.notification_prefs).quietHours.end)
  const [eveningTime, setEveningTime] = useState(() => parseNotificationPrefs(profile?.notification_prefs).eveningNudge.time)
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({})
  const [statusMsg, setStatusMsg] = useState('')
  const [pushMsg, setPushMsg] = useState('')
  const [pushActive, setPushActive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [softSounds, setSoftSounds] = useState(() => getSoftSoundsEnabled())
  const [installReady, setInstallReady] = useState(() => canPromptInstall())
  const [installMsg, setInstallMsg] = useState('')
  const [lastExpandedModule, setLastExpandedModule] = useState<NotificationModuleId | null>(null)
  const drawerRefs = useRef<Partial<Record<NotificationModuleId, HTMLDivElement | null>>>({})
  const quietHoursRef = useRef<HTMLDivElement>(null)
  const guideRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!lastExpandedModule) return
    return scrollPanelIntoView(drawerRefs.current[lastExpandedModule])
  }, [lastExpandedModule])

  useEffect(() => {
    if (!guideOpen) return
    return scrollPanelIntoView(guideRef.current)
  }, [guideOpen])

  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim()
  const support = webPushSupport()
  const standalone = isStandalonePwa()

  const rawNotifPrefs = profile?.notification_prefs
  useEffect(() => {
    const parsed = parseNotificationPrefs(rawNotifPrefs)
    setPrefs(parsed)
    setQuietStart(parsed.quietHours.start)
    setQuietEnd(parsed.quietHours.end)
    setEveningTime(parsed.eveningNudge.time)
  }, [rawNotifPrefs])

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
    markLocalProfileWrite()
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

  function toggleModuleExpanded(id: NotificationModuleId) {
    const opening = !expandedModules[id]
    setExpandedModules((prev) => ({ ...prev, [id]: opening }))
    setLastExpandedModule(opening ? id : null)
  }

  function toggleModuleInApp(mod: NotificationModuleDef, next: boolean) {
    const nextItems = { ...prefs.items }
    for (const sub of mod.submodules) {
      nextItems[sub.key] = next
    }
    void savePrefs({ ...prefs, items: nextItems })
  }

  function toggleModulePush(mod: NotificationModuleDef, next: boolean) {
    const nextPush = { ...prefs.push }
    for (const sub of mod.submodules) {
      if (!NO_OP_PUSH_TYPES.has(sub.key)) nextPush[sub.key] = next
    }
    void savePrefs({ ...prefs, push: nextPush })
  }

  function saveQuietHours(start = quietStart, end = quietEnd) {
    if (start === prefs.quietHours.start && end === prefs.quietHours.end) return
    void savePrefs({
      ...prefs,
      quietHours: { ...prefs.quietHours, start, end },
    })
  }

  function toggleSubInApp(key: NotificationType, next: boolean) {
    void savePrefs({
      ...prefs,
      items: { ...prefs.items, [key]: next },
    })
  }

  function toggleSubPush(key: NotificationType, next: boolean) {
    void savePrefs({
      ...prefs,
      push: { ...prefs.push, [key]: next },
    })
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
      const reg = await navigator.serviceWorker.register(swUrl, { updateViaCache: 'none' })
      await navigator.serviceWorker.ready
      const expectedKey = urlBase64ToUint8Array(vapidPublicKey)
      let existing = await reg.pushManager.getSubscription()
      if (existing?.options?.applicationServerKey) {
        const currentKey = new Uint8Array(existing.options.applicationServerKey)
        if (!bytesEqual(currentKey, expectedKey)) {
          await existing.unsubscribe()
          existing = null
        }
      }
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey,
        }))
      const subJson = sub.toJSON()
      const p256dh = subJson.keys?.p256dh ?? ''
      const authKey = subJson.keys?.auth ?? ''
      if (!subJson.endpoint || !p256dh || !authKey) throw new Error('Missing push subscription keys')

      const { error } = await supabase.from('push_subscriptions').upsert(
        {
          user_id: profile.id,
          endpoint: subJson.endpoint,
          p256dh,
          auth_key: authKey,
        },
        { onConflict: 'user_id,endpoint' },
      )
      if (error) {
        setPushMsg(SAVE_PROBLEM)
      } else {
        setPushActive(true)
        setPushMsg('Push notifications are on for this device 🔔')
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
        await supabase.from('push_subscriptions').delete().eq('user_id', profile.id).eq('endpoint', endpoint)
      }
      setPushActive(false)
      setPushMsg('Push notifications turned off for this device.')
    } catch {
      setPushMsg(SAVE_PROBLEM)
    } finally {
      setPushBusy(false)
    }
  }

  async function sendTestPush() {
    if (pushBusy) return
    setPushBusy(true)
    setPushMsg('')
    try {
      const { data, error } = await supabase.functions.invoke('send-push', {
        body: { selfTest: true },
      })
      if (error) {
        setPushMsg('Could not reach the push service right now. Make sure send-push is deployed.')
      } else {
        const res = (data ?? {}) as {
          skipped?: string
          sent?: number
          pruned?: number
          failedStatus?: number
          failedReason?: string
        }
        if (res.skipped === 'unconfigured') {
          setPushMsg('VAPID secrets are not configured in Supabase Edge Functions yet.')
        } else if (res.sent && res.sent > 0) {
          setPushMsg('Test push sent! You should see a notification in a second 🔔')
        } else if (res.failedStatus !== undefined) {
          setPushMsg(
            `Push server returned HTTP ${res.failedStatus}${res.failedReason ? ` (${res.failedReason})` : ''}. Double-check your VAPID keys.`,
          )
        } else if (res.pruned && res.pruned > 0) {
          setPushMsg('This device subscription expired — tap Turn off, then Turn on again.')
        } else {
          setPushMsg('No saved subscription found for your account — tap Turn off, then Turn on again.')
        }
      }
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

        {prefs.enabled && (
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
                Customize each module
              </p>
              <ul className="flex flex-col gap-3">
                {NOTIFICATION_MODULES.map((mod) => {
                  const activeSubs = mod.submodules.filter((s) => prefs.items[s.key])
                  const moduleOn = activeSubs.length > 0
                  const modulePushOn = activeSubs.some((s) => prefs.push[s.key])
                  const isOpen = Boolean(expandedModules[mod.id])

                  return (
                    <li key={mod.id} className="flex flex-col">
                      <div className="notif-card">
                        <div className="flex items-center justify-between gap-2.5 px-4 py-3 sm:gap-3">
                          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                            <span aria-hidden="true" className="shrink-0 text-2xl leading-none">
                              {mod.emoji}
                            </span>
                            <p className="min-w-0 flex-1 font-heading text-base font-semibold leading-snug text-ink">{mod.label}</p>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <CuteSwitch
                              checked={moduleOn}
                              disabled={busy}
                              label={mod.label}
                              onChange={(next) => toggleModuleInApp(mod, next)}
                            />
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={isOpen ? `Collapse ${mod.label} options` : `Expand ${mod.label} options`}
                              onClick={() => toggleModuleExpanded(mod.id)}
                              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card2 text-ink-soft transition-colors hover:bg-bg"
                            >
                              <ChevronIcon up={isOpen} />
                            </button>
                          </div>
                        </div>
                      </div>

                      {isOpen && (
                        <div
                          ref={(el) => {
                            drawerRefs.current[mod.id] = el
                          }}
                          className="notif-sub-drawer notif-drawer-tint scroll-panel"
                        >
                          {prefs.pushEnabled && moduleOn && (
                            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
                              <span className="text-sm font-semibold text-ink">All {mod.label} push alerts</span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={modulePushOn}
                                aria-label={`Push notification for ${mod.label}`}
                                disabled={busy}
                                onClick={() => toggleModulePush(mod, !modulePushOn)}
                                className="cute-push-pill"
                              >
                                <span className="cute-push-dot" aria-hidden="true" />
                                <span>Push {modulePushOn ? 'on' : 'off'}</span>
                              </button>
                            </div>
                          )}
                          <ul className="flex flex-col px-3 py-1">
                            {mod.submodules.map((sub) => {
                              const subOn = prefs.items[sub.key]
                              const subPushOn = prefs.push[sub.key]
                              return (
                                <li
                                  key={sub.key}
                                  className="notif-sub-row flex flex-wrap items-center justify-between gap-2 py-2"
                                >
                                  <span className="min-w-0 flex-1 text-sm font-semibold text-ink">
                                    {sub.label}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {prefs.pushEnabled && subOn && !NO_OP_PUSH_TYPES.has(sub.key) && (
                                      <button
                                        type="button"
                                        role="switch"
                                        aria-checked={subPushOn}
                                        aria-label={`Push notification for ${sub.label}`}
                                        disabled={busy}
                                        onClick={() => toggleSubPush(sub.key, !subPushOn)}
                                        className="cute-push-pill"
                                      >
                                        <span className="cute-push-dot" aria-hidden="true" />
                                        <span>Push {subPushOn ? 'on' : 'off'}</span>
                                      </button>
                                    )}
                                    <CuteSwitch
                                      checked={subOn}
                                      disabled={busy}
                                      label={sub.label}
                                      onChange={(next) => toggleSubInApp(sub.key, next)}
                                    />
                                  </div>
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl bg-bg px-4 py-3">
              <div>
                <p className="font-heading text-base font-semibold text-ink">Keep notifications for deleted items</p>
                <p className="text-xs text-ink-soft">
                  Accessibility: keep bell &amp; phone alerts even if the other person deletes a note, promise, or voice note
                </p>
              </div>
              <CuteSwitch
                checked={prefs.keepDeletedNotifications}
                disabled={busy}
                label="Keep notifications for deleted items"
                onChange={(next) => void savePrefs({ ...prefs, keepDeletedNotifications: next })}
              />
            </div>

            {prefs.pushEnabled && (
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-heading text-base font-semibold text-ink">Quiet hours</p>
                    <p className="text-xs text-ink-soft">
                      Shhh, sleepy hours — we&apos;ll hold phone alerts until morning ({profile.timezone}) 🌙
                    </p>
                  </div>
                  <CuteSwitch
                    checked={prefs.quietHours.enabled}
                    disabled={busy}
                    label="Quiet hours"
                    onChange={(next) => {
                      void savePrefs({
                        ...prefs,
                        quietHours: { ...prefs.quietHours, enabled: next },
                      })
                      if (next) {
                        window.setTimeout(() => scrollPanelIntoView(quietHoursRef.current), 40)
                      }
                    }}
                  />
                </div>

                {prefs.quietHours.enabled && (
                  <div ref={quietHoursRef} className="scroll-panel flex flex-col gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 text-sm font-semibold">
                        Start
                        <input
                          type="time"
                          className="field"
                          disabled={busy}
                          value={quietStart}
                          onChange={(e) => setQuietStart(e.target.value)}
                          onBlur={() => saveQuietHours(quietStart, quietEnd)}
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-sm font-semibold">
                        End
                        <input
                          type="time"
                          className="field"
                          disabled={busy}
                          value={quietEnd}
                          onChange={(e) => setQuietEnd(e.target.value)}
                          onBlur={() => saveQuietHours(quietStart, quietEnd)}
                        />
                      </label>
                    </div>
                    {(quietStart !== prefs.quietHours.start || quietEnd !== prefs.quietHours.end) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => saveQuietHours(quietStart, quietEnd)}
                        className="btn-soft self-start text-sm"
                      >
                        Save quiet hours
                      </button>
                    )}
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
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Gentle evening nudge <span aria-hidden="true">🌙</span></h2>
            <p className="text-sm text-ink-soft">
              Optional daily &ldquo;thinking of you&rdquo; reminder (off by default; skips quiet hours)
            </p>
          </div>
          <CuteSwitch
            checked={prefs.eveningNudge.enabled}
            disabled={busy}
            label="Gentle evening nudge"
            onChange={(next) =>
              void savePrefs({
                ...prefs,
                eveningNudge: { ...prefs.eveningNudge, enabled: next, time: eveningTime },
              })
            }
          />
        </div>
        {prefs.eveningNudge.enabled && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Remind me around
              <input
                type="time"
                className="field min-h-[44px]"
                disabled={busy}
                value={eveningTime}
                onChange={(e) => setEveningTime(e.target.value)}
                onBlur={() => {
                  if (eveningTime !== prefs.eveningNudge.time) {
                    void savePrefs({
                      ...prefs,
                      eveningNudge: { ...prefs.eveningNudge, time: eveningTime },
                    })
                  }
                }}
              />
            </label>
            {eveningTime !== prefs.eveningNudge.time && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void savePrefs({
                    ...prefs,
                    eveningNudge: { ...prefs.eveningNudge, time: eveningTime },
                  })
                }
                className="btn-soft !min-h-[44px] text-sm"
              >
                Save time
              </button>
            )}
          </div>
        )}
      </section>

      <section className="card flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Gentle sounds</h2>
          <p className="text-sm text-ink-soft">
            Soft chimes when sending warmth or breaking a letter seal (respects reduced motion)
          </p>
        </div>
        <CuteSwitch
          checked={softSounds}
          label="Gentle sounds"
          onChange={(next) => {
            setSoftSounds(next)
            setSoftSoundsEnabled(next)
            if (next) playSoftSound('chime', true)
          }}
        />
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
              ? `On iPhone and iPad, push notifications work after adding ${DEFAULT_SITE_NAME} to your Home Screen (iOS 16.4+) and opening it from there.`
              : 'This browser does not support Web Push notifications, so we will keep everything fresh in your in-app bell.'}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {pushActive ? (
              <>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void sendTestPush()}
                  className="btn-primary"
                >
                  Send test push 🔔
                </button>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void disablePush()}
                  className="btn-soft"
                >
                  Turn off push on this device
                </button>
              </>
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
          <div ref={guideRef} className="scroll-panel flex flex-col gap-3 text-sm text-ink-soft">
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
