import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { markLocalProfileWrite, useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useTheme, type ThemeMode } from '../../app/ThemeProvider'
import { useToast } from '../../app/Toast'
import { Avatar, isAvatarPhotoPath } from '../../components/Avatar'
import { AvatarCropSheet } from '../../components/AvatarCropSheet'
import { PetTourSheet } from '../../components/PetOnboardingCard'
import { SAVE_PROBLEM } from '../../lib/errors'
import { getLastExportedAt, isExportReminderDue } from '../../lib/exportZip'
import { makeUuid } from '../../lib/id'
import { ImageError, imageExtensionFor, isHeic, isPhotoFile, prepareSelfie } from '../../lib/image'
import {
  DEFAULT_GOODNIGHT_HOURS,
  canPromptInstall,
  isStandalonePwa,
  parseNotificationPrefs,
  subscribeInstallPrompt,
  triggerInstallPrompt,
} from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { getSoftSoundsEnabled, playSoftSound, setSoftSoundsEnabled } from '../../lib/sound'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { ACCENT_THEMES, formatAccentThemeLabel, type AccentThemeId } from '../../lib/surprises'
import { formatShortDate } from '../../lib/time'
import { APP_VERSION } from '../../lib/version'

const AVATAR_EMOJIS = ['🌸', '🌙', '☀️', '💗', '🍓', '☁️', '🌷', '🧸', '🦋', '✨', '🍑', '🐾'] as const

const COMMON_TIMEZONES = [
  'Asia/Karachi',
  'UTC',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Australia/Sydney',
]

export function ProfileTab() {
  const { profile, other, refresh, signOut } = useAuth()
  const [name, setName] = useState(profile?.display_name ?? '')
  const [nick, setNick] = useState(other?.nickname ?? '')
  const [avatar, setAvatar] = useState<string>(profile?.avatar ?? '')
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [preparingAvatar, setPreparingAvatar] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const nickInputRef = useRef<HTMLInputElement>(null)
  const [timezone, setTimezone] = useState<string>(profile?.timezone ?? 'UTC')
  const [skipPose, setSkipPose] = useState(Boolean(profile?.skip_pose_prompt))
  const [nameMessage, setNameMessage] = useState('')
  const [nickMessage, setNickMessage] = useState('')
  const [avatarMessage, setAvatarMessage] = useState('')
  const [tzMessage, setTzMessage] = useState('')
  const [poseMessage, setPoseMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (document.activeElement !== nameInputRef.current) {
      setName(profile?.display_name ?? '')
    }
  }, [profile?.display_name])

  useEffect(() => {
    if (document.activeElement !== nickInputRef.current) {
      setNick(other?.nickname ?? '')
    }
  }, [other?.nickname])

  useEffect(() => {
    setSkipPose(Boolean(profile?.skip_pose_prompt))
  }, [profile?.skip_pose_prompt])

  useEffect(() => {
    setAvatar(profile?.avatar ?? '')
  }, [profile?.avatar])

  useEffect(() => {
    setTimezone(profile?.timezone ?? 'UTC')
  }, [profile?.timezone])

  const timezoneChoices = useMemo(() => {
    const detected = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      } catch {
        return 'UTC'
      }
    })()
    const set = new Set<string>([...COMMON_TIMEZONES, detected, profile?.timezone || 'UTC'])
    return Array.from(set).sort()
  }, [profile?.timezone])

  if (!profile) return null

  async function saveName(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    setBusy(true)
    setNameMessage('')
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: name.trim() || profile.display_name })
      .eq('id', profile.id)
    if (error) setNameMessage(SAVE_PROBLEM)
    else {
      await refresh()
      setNameMessage('Saved ☁️')
    }
    setBusy(false)
  }

  async function saveNickname(e: FormEvent) {
    e.preventDefault()
    if (!other) return
    setBusy(true)
    setNickMessage('')
    const { error } = await supabase.rpc('set_nickname', { target: other.id, new_nickname: nick })
    if (error) setNickMessage(SAVE_PROBLEM)
    else {
      await refresh()
      setNickMessage(nick.trim() ? `${other.display_name} will see it next time they open the corner ☁️` : 'Nickname cleared ☁️')
    }
    setBusy(false)
  }

  async function saveAvatar(nextAvatar: string | null) {
    if (!profile) return
    const previousAvatar = profile.avatar
    setAvatar(nextAvatar ?? '')
    setBusy(true)
    setAvatarMessage('')
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ avatar: nextAvatar })
      .eq('id', profile.id)
    if (error) {
      setAvatar(previousAvatar ?? '')
      setAvatarMessage(SAVE_PROBLEM)
    } else {
      if (previousAvatar && isAvatarPhotoPath(previousAvatar) && previousAvatar !== nextAvatar) {
        await supabase.storage.from('memories').remove([previousAvatar]).catch(() => undefined)
      }
      await refresh()
      setAvatarMessage('Avatar saved ☁️')
    }
    setBusy(false)
  }

  async function handleAvatarFilePick(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null
    e.target.value = ''
    if (!picked) return
    if (!isPhotoFile(picked)) {
      setAvatarMessage('Please pick a photo (JPEG, PNG, WebP, or HEIC).')
      return
    }
    if (isHeic(picked)) {
      setPreparingAvatar(true)
      setAvatarMessage('Preparing iPhone photo…')
      try {
        const converted = await prepareSelfie(picked)
        setAvatarMessage('')
        setCropFile(converted)
      } catch (err) {
        setAvatarMessage(err instanceof ImageError ? err.message : SAVE_PROBLEM)
      } finally {
        setPreparingAvatar(false)
      }
      return
    }
    setAvatarMessage('')
    setCropFile(picked)
  }

  async function handleAvatarCropSave(cropped: File) {
    if (!profile) return
    const previousAvatar = profile.avatar
    const ext = imageExtensionFor(cropped)
    const path = `avatars/${profile.id}/${makeUuid()}.${ext}`
    setBusy(true)
    setAvatarMessage('')
    markLocalProfileWrite()

    const uploaded = await uploadWithRollback({
      bucket: 'memories',
      path,
      file: cropped,
      contentType: cropped.type || 'image/webp',
      insertRow: async () => {
        const { error } = await supabase
          .from('profiles')
          .update({ avatar: path })
          .eq('id', profile.id)
        return { error }
      },
    })

    if (uploaded.error) {
      setAvatarMessage(SAVE_PROBLEM)
    } else {
      if (previousAvatar && isAvatarPhotoPath(previousAvatar) && previousAvatar !== path) {
        await supabase.storage.from('memories').remove([previousAvatar]).catch(() => undefined)
      }
      setAvatar(path)
      setCropFile(null)
      await refresh()
      setAvatarMessage(`Profile photo saved (${Math.max(1, Math.round(cropped.size / 1024))} KB)`)
    }
    setBusy(false)
  }

  async function saveTimezone(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    setBusy(true)
    setTzMessage('')
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ timezone })
      .eq('id', profile.id)
    if (error) setTzMessage(SAVE_PROBLEM)
    else {
      await refresh()
      setTzMessage('Timezone saved ☁️')
    }
    setBusy(false)
  }

  async function toggleSkipPose(next: boolean) {
    if (!profile) return
    setSkipPose(next)
    setBusy(true)
    setPoseMessage('')
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ skip_pose_prompt: next })
      .eq('id', profile.id)
    if (error) {
      setSkipPose(!next)
      setPoseMessage(SAVE_PROBLEM)
    } else {
      await refresh()
      setPoseMessage('Saved ☁️')
    }
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Avatar name={name || profile.display_name} role={profile.role} avatar={avatar || null} size={60} />
            <div>
              <h2 className="text-xl font-semibold">Avatar</h2>
              <p className="text-xs text-ink-soft">Upload &amp; crop a tiny photo, pick an emoji, or keep your initial.</p>
            </div>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.heic,.heif"
              className="hidden"
              onChange={(e) => void handleAvatarFilePick(e)}
            />
            <button
              type="button"
              disabled={busy || preparingAvatar}
              onClick={() => fileInputRef.current?.click()}
              className="btn-primary !min-h-[44px] !px-4 text-sm"
            >
              {preparingAvatar ? 'Preparing…' : 'Upload photo'}
            </button>
            <button
              type="button"
              disabled={busy || preparingAvatar}
              aria-pressed={avatar === ''}
              onClick={() => void saveAvatar(null)}
              className={`btn-soft justify-center !min-h-[44px] !px-4 text-sm ${avatar === '' ? 'ring-2 ring-primary' : ''}`}
            >
              Initial only
            </button>
          </div>
        </div>
        <div className="grid grid-cols-6 justify-items-center gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Pick an avatar emoji">
          {AVATAR_EMOJIS.map((em) => {
            const active = avatar === em
            return (
              <button
                key={em}
                type="button"
                disabled={busy || preparingAvatar}
                aria-pressed={active}
                aria-label={`Choose avatar ${em}`}
                onClick={() => void saveAvatar(em)}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-xl transition-transform active:scale-95 ${
                  active ? 'bg-primary text-on-primary shadow-soft ring-2 ring-primary' : 'bg-card2'
                }`}
              >
                <span aria-hidden="true">{em}</span>
              </button>
            )
          })}
        </div>
        <p role="status" aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">{avatarMessage}</p>
      </section>

      <AvatarCropSheet
        file={cropFile}
        onClose={() => setCropFile(null)}
        onSave={handleAvatarCropSave}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <form onSubmit={saveName} className="card flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Your name
            <input
              ref={nameInputRef}
              className="field"
              maxLength={24}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <p aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">{nameMessage}</p>
          <button className="btn-primary mt-auto self-start" type="submit" disabled={busy}>Save</button>
        </form>

        {other && (
          <form onSubmit={saveNickname} className="card flex flex-col gap-3">
            <h2 className="text-xl font-semibold">A nickname for {other.display_name}</h2>
            <p className="text-sm text-ink-soft">
              {other.display_name} sees the one you pick here, and you see the one they pick for you.{' '}
              {profile.nickname ? `Right now they call you “${profile.nickname}”.` : `${other.display_name} hasn't picked one for you yet.`}
            </p>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Nickname
              <input
                ref={nickInputRef}
                className="field"
                maxLength={24}
                placeholder="Something sweet"
                value={nick}
                onChange={(e) => setNick(e.target.value)}
              />
            </label>
            <p aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">{nickMessage}</p>
            <button className="btn-primary mt-auto self-start" type="submit" disabled={busy}>Save nickname</button>
          </form>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <form onSubmit={saveTimezone} className="card flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Your timezone
            <select
              className="field"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {timezoneChoices.map((zone) => (
                <option key={zone} value={zone}>{zone}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-ink-soft">Daily resets, quiet hours, and surprises follow your own local clock.</p>
          <p aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">{tzMessage}</p>
          <button className="btn-primary mt-auto self-start" type="submit" disabled={busy}>Save timezone</button>
        </form>

        <section className="card flex flex-col gap-2">
          <h2 className="text-xl font-semibold">Show Up preferences</h2>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={skipPose}
              disabled={busy}
              onChange={(e) => void toggleSkipPose(e.target.checked)}
              className="h-5 w-5 accent-[var(--primary)]"
            />
            Skip daily pose prompt in Show Up
          </label>
          <p role="status" aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">
            {poseMessage}
          </p>
        </section>
      </div>

      <button className="btn-soft self-start" type="button" onClick={() => void signOut()}>Sign out</button>
    </div>
  )
}

const MODES: { id: ThemeMode; label: string }[] = [
  { id: 'auto', label: 'Match my phone' },
  { id: 'light', label: 'Day' },
  { id: 'night', label: 'Night' },
]

export function ThemeTab() {
  const { mode, setMode, accent, resolved, setAccent } = useTheme()
  const { profile, settings, refresh } = useAuth()
  const { data: corner } = useCornerData()
  const toast = useToast()
  const [softSounds, setSoftSounds] = useState<boolean>(getSoftSoundsEnabled)
  const [accentMsg, setAccentMsg] = useState('')
  const [savingAccent, setSavingAccent] = useState(false)
  const initialGoodnight = parseNotificationPrefs(profile?.notification_prefs).goodnightHours
  const [gnStart, setGnStart] = useState(initialGoodnight.start)
  const [gnEnd, setGnEnd] = useState(initialGoodnight.end)
  const [savingGn, setSavingGn] = useState(false)
  const [gnMsg, setGnMsg] = useState('')

  const rawNotifPrefs = profile?.notification_prefs
  useEffect(() => {
    const parsed = parseNotificationPrefs(rawNotifPrefs).goodnightHours
    setGnStart(parsed.start)
    setGnEnd(parsed.end)
  }, [rawNotifPrefs])

  async function saveGoodnightTimes(nextStart = gnStart, nextEnd = gnEnd) {
    if (!profile) return
    if (nextStart === nextEnd) {
      setGnMsg('Start and end time must be different.')
      return
    }
    setSavingGn(true)
    setGnMsg('')
    const current = parseNotificationPrefs(profile.notification_prefs)
    const nextPrefs = {
      ...current,
      goodnightHours: { start: nextStart, end: nextEnd },
    }
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ notification_prefs: nextPrefs as unknown as Record<string, unknown> })
      .eq('id', profile.id)
    setSavingGn(false)
    if (error) {
      setGnMsg(SAVE_PROBLEM)
    } else {
      setGnStart(nextStart)
      setGnEnd(nextEnd)
      setGnMsg('Goodnight times saved 🌙')
      await refresh()
    }
  }

  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const unlockedSet = new Set(corner?.unlockedItems ?? [])

  async function pickTheme(id: AccentThemeId) {
    const prevAccent = accent
    setAccent(id)
    setAccentMsg('')
    if (!profile) return
    setSavingAccent(true)
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ accent_theme: id })
      .eq('id', profile.id)
    setSavingAccent(false)
    if (error) {
      setAccent(prevAccent)
      setAccentMsg(SAVE_PROBLEM)
    } else {
      playSoftSound('chime')
      await refresh()
      if (id === 'pet_paws') {
        const msg = `Woof! ${petName} curled up in your background! 🐾💗`
        setAccentMsg(msg)
        toast.show({ message: msg })
      } else {
        setAccentMsg('Theme saved')
      }
    }
  }

  function handleSoundsToggle(next: boolean) {
    setSoftSounds(next)
    setSoftSoundsEnabled(next)
    if (next) playSoftSound('chime', true)
  }

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="theme-look-heading" className="card flex flex-col gap-2">
        <h2 id="theme-look-heading" className="mb-1 font-heading text-lg font-semibold">How should it look?</h2>
        <div role="radiogroup" aria-labelledby="theme-look-heading" className="flex flex-col gap-1">
          {MODES.map((m) => (
            <label key={m.id} className="flex min-h-[44px] items-center gap-3">
              <input type="radio" name="theme" checked={mode === m.id} onChange={() => setMode(m.id)} className="h-5 w-5 accent-[var(--primary)]" />
              {m.label}
            </label>
          ))}
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-semibold">Custom Themes</h2>
          <Link to={PATHS.unlockables} className="inline-flex min-h-[44px] items-center text-xs font-semibold text-primary underline">
            See unlock milestones →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {ACCENT_THEMES.map((t) => {
            const unlocked = t.unlockKey === null || unlockedSet.has(t.unlockKey)
            const active = accent === t.id
            const bgPreview = resolved === 'night' ? t.darkBg : t.lightBg
            const displayLabel = formatAccentThemeLabel(t, petName)
            return (
              <button
                key={t.id}
                type="button"
                disabled={!unlocked || savingAccent}
                aria-pressed={active}
                onClick={() => void pickTheme(t.id)}
                className={`flex min-h-[52px] items-center gap-2 rounded-2xl px-2.5 py-2 text-left text-sm font-semibold sm:gap-2.5 sm:px-3 ${
                  active
                    ? 'bg-card2 ring-2 ring-primary'
                    : unlocked
                      ? 'bg-bg'
                      : 'cursor-not-allowed border-2 border-dashed border-line bg-card2'
                }`}
              >
                <span
                  className={`accent-swatch-dot shrink-0 ${unlocked ? '' : 'opacity-50'}`}
                  style={{
                    background: `linear-gradient(135deg, ${t.swatch} 55%, ${bgPreview} 55%)`,
                  }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm leading-tight text-ink [overflow-wrap:break-word]">
                    {displayLabel}
                  </span>
                  <span className="mt-0.5 block text-xs font-normal text-ink-soft">
                    {active ? 'Active' : unlocked ? (t.unlockKey === null ? 'Default' : 'Unlocked') : '🔒 Still ours to find'}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
        <p role="status" aria-live="polite" className="min-h-[1.25rem] text-xs text-ink-soft">{accentMsg}</p>
      </section>

      <section className="card flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold">Goodnight mode 🌙</h2>
          <p className="text-sm text-ink-soft">
            Dims Home softly and offers the quiet &ldquo;Tuck in&rdquo; card between these hours in your timezone.
          </p>
        </div>
        <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Starts
            <input
              type="time"
              className="field min-h-[44px]"
              value={gnStart}
              disabled={savingGn}
              onChange={(e) => {
                setGnStart(e.target.value)
                setGnMsg('')
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Ends
            <input
              type="time"
              className="field min-h-[44px]"
              value={gnEnd}
              disabled={savingGn}
              onChange={(e) => {
                setGnEnd(e.target.value)
                setGnMsg('')
              }}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingGn}
            onClick={() => void saveGoodnightTimes()}
            className="btn-primary !min-h-[44px] !px-4 text-sm"
          >
            {savingGn ? 'Saving…' : 'Save times'}
          </button>
          <button
            type="button"
            disabled={savingGn}
            onClick={() => void saveGoodnightTimes(DEFAULT_GOODNIGHT_HOURS.start, DEFAULT_GOODNIGHT_HOURS.end)}
            className="btn-soft !min-h-[44px] !px-4 text-sm"
          >
            Reset to 11 PM – 6 AM
          </button>
        </div>
        <p role="status" aria-live="polite" className="min-h-[1.25rem] text-xs text-ink-soft">{gnMsg}</p>
      </section>

      <section className="card flex flex-col gap-2">
        <h2 className="font-heading text-lg font-semibold">Sound &amp; motion</h2>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            checked={softSounds}
            onChange={(e) => handleSoundsToggle(e.target.checked)}
            className="h-5 w-5 accent-[var(--primary)]"
          />
          Soft UI sounds (gentle pops &amp; chimes)
        </label>
        <p className="text-xs text-ink-soft">
          Animations automatically respect your device&apos;s <strong>Reduce Motion</strong> accessibility setting.
        </p>
      </section>
    </div>
  )
}

export function AboutTab() {
  const { profile, settings } = useAuth()
  const { data } = useCornerData()
  const [installable, setInstallable] = useState<boolean>(canPromptInstall)
  const [tourOpen, setTourOpen] = useState(false)
  const standalone = isStandalonePwa()
  const lastExported = profile ? getLastExportedAt(profile.id) : null
  const reminderDue = isExportReminderDue(lastExported)
  const tz = profile?.timezone ?? 'UTC'
  const petName = data?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Junie'

  useEffect(() => subscribeInstallPrompt(() => setInstallable(canPromptInstall())), [])

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
      <div className="card flex flex-col gap-2">
        <p className="font-heading text-lg font-semibold">About this corner</p>
        <p className="text-ink-soft">Version {APP_VERSION}</p>
        <p className="text-sm text-ink-soft">
          App mode: <strong className="text-ink">{standalone ? 'Installed on home screen ✨' : 'Running in browser'}</strong>
        </p>
        {!standalone && installable && (
          <button
            type="button"
            className="btn-primary mt-1 self-start !min-h-[44px] text-sm"
            onClick={() => void triggerInstallPrompt()}
          >
            Install app
          </button>
        )}
        {data?.usedLegacyFallback && (
          <p role="status" className="rounded-2xl bg-card2 px-3 py-2 text-xs text-ink-soft">
            A database update is waiting to be applied in Supabase — see README.md when you&apos;re ready.
          </p>
        )}
        <button
          type="button"
          className="btn-soft mt-1 self-start !min-h-[44px] text-sm"
          onClick={() => setTourOpen(true)}
        >
          Take {petName}&apos;s tour again <span aria-hidden="true">🐾</span>
        </button>
      </div>
      <PetTourSheet open={tourOpen} onClose={() => setTourOpen(false)} />

      <div className="card flex flex-col gap-2">
        <p className="font-heading text-base font-semibold">Backup &amp; memories export</p>
        <p className="text-sm text-ink-soft">
          {lastExported
            ? `Last backed up on ${formatShortDate(lastExported, tz)}.`
            : 'No backup downloaded on this device yet.'}
          {reminderDue ? ' Consider downloading a fresh backup ZIP this month.' : ''} You can also export just your
          memories &amp; attached media anytime.
        </p>
        <Link to={PATHS.backup} className="btn-soft self-start !min-h-[44px] text-sm">
          Open Backup &amp; Export →
        </Link>
      </div>
    </div>
  )
}
