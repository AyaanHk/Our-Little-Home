import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { markLocalProfileWrite, useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useTheme, type ThemeMode } from '../../app/ThemeProvider'
import { useToast } from '../../app/Toast'
import { Avatar, isAvatarPhotoPath } from '../../components/Avatar'
import { AvatarCropSheet } from '../../components/AvatarCropSheet'
import { CozyTimePicker } from '../../components/CozyTimePicker'
import { CuteSwitch } from '../../components/CuteSwitch'
import { ArrowRightIcon } from '../../components/CuteIcons'
import { PetTourSheet } from '../../components/PetOnboardingCard'
import { SAVE_PROBLEM } from '../../lib/errors'
import { formatClientErrorDetails } from '../../lib/errorLog'
import { getLastExportedAt, isExportReminderDue } from '../../lib/exportZip'
import { makeUuid } from '../../lib/id'
import { loadMobileNavSlots, saveMobileNavSlots, subscribeMobileNavSlots } from '../../lib/mobileNav'
import { MODULES } from '../../app/modules'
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
        <div className="grid grid-cols-6 justify-items-center gap-2 rounded-2xl bg-bg p-2.5 sm:grid-cols-8" role="group" aria-label="Pick an avatar emoji">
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
              className="field select-cozy"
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
          <div className="flex min-h-[44px] items-center justify-between gap-3">
            <span className="text-sm font-semibold">Skip daily pose prompt in Show Up</span>
            <CuteSwitch
              checked={skipPose}
              disabled={busy}
              label="Skip daily pose prompt in Show Up"
              onChange={(next) => void toggleSkipPose(next)}
            />
          </div>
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
  const [mobileSlots, setMobileSlots] = useState<string[]>(() => loadMobileNavSlots(profile?.id))

  useEffect(() => {
    setMobileSlots(loadMobileNavSlots(profile?.id))
    return subscribeMobileNavSlots(() => {
      setMobileSlots(loadMobileNavSlots(profile?.id))
    })
  }, [profile?.id])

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
      <section aria-labelledby="theme-look-heading" className="card flex flex-col gap-3">
        <h2 id="theme-look-heading" className="font-heading text-lg font-semibold">How should it look?</h2>
        <div role="radiogroup" aria-labelledby="theme-look-heading" className="grid grid-cols-3 gap-2.5">
          {MODES.map((m) => {
            const selected = mode === m.id
            const emoji = m.id === 'light' ? '☀️' : m.id === 'night' ? '🌙' : '🌗'
            const cardBg =
              m.id === 'light'
                ? 'linear-gradient(135deg, #FFF8F0 55%, #FFD6E0 100%)'
                : m.id === 'night'
                  ? 'linear-gradient(135deg, #2B2234 55%, #4B3B6B 100%)'
                  : 'linear-gradient(135deg, #FFF8F0 50%, #2B2234 50%)'
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setMode(m.id)}
                className={`flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 p-2 text-center transition-transform active:scale-95 ${
                  selected ? 'border-primary bg-paper-tint shadow-soft' : 'border-paper-line bg-paper'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-xl shadow-soft"
                  style={{ background: cardBg }}
                >
                  {emoji}
                </span>
                <span className="text-xs font-semibold leading-tight text-ink">
                  {m.label}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-semibold">Custom Themes</h2>
          <Link to={PATHS.unlockables} className="group inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-primary hover:underline">
            <span>See unlock milestones</span>
            <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 opacity-75 transition-transform group-hover:translate-x-0.5" />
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
        <div className="flex flex-wrap gap-4">
          <CozyTimePicker
            label="Starts"
            value={gnStart}
            disabled={savingGn}
            onChange={(next) => {
              setGnStart(next)
              void saveGoodnightTimes(next, gnEnd)
            }}
          />
          <CozyTimePicker
            label="Ends"
            value={gnEnd}
            disabled={savingGn}
            onChange={(next) => {
              setGnEnd(next)
              void saveGoodnightTimes(gnStart, next)
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingGn}
            onClick={() => void saveGoodnightTimes(DEFAULT_GOODNIGHT_HOURS.start, DEFAULT_GOODNIGHT_HOURS.end)}
            className="btn-soft !min-h-[44px] !px-4 text-sm"
          >
            Reset to 11 PM – 6 AM
          </button>
          {gnMsg && <span role="status" aria-live="polite" className="text-xs font-semibold text-ink-soft">{gnMsg}</span>}
        </div>
      </section>

      <section className="card flex flex-col gap-2">
        <h2 className="font-heading text-lg font-semibold">Sound &amp; motion</h2>
        <div className="flex min-h-[44px] items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink">Soft UI sounds (on this phone)</p>
            <p className="text-xs text-ink-soft">Gentle pops &amp; chimes when sending warmth or opening letters.</p>
          </div>
          <CuteSwitch
            checked={softSounds}
            label="Soft UI sounds on this phone"
            onChange={(next) => handleSoundsToggle(next)}
          />
        </div>
        <p className="text-xs text-ink-soft">
          Animations automatically respect your device&apos;s <strong>Reduce Motion</strong> accessibility setting.
        </p>
      </section>

      {/* N-11: Text size & Match my love */}
      <section className="card flex flex-col gap-3">
        <h2 className="font-heading text-lg font-semibold">Reading comfort</h2>
        <div className="segmented-tray grid grid-cols-3" role="group" aria-label="Text size">
          {(
            [
              { id: 'normal', label: 'Normal' },
              { id: 'large', label: 'Larger' },
              { id: 'largest', label: 'Largest' },
            ] as const
          ).map((opt) => {
            const currentScale = (profile as { text_scale?: string } | null)?.text_scale ?? 'normal'
            const active = currentScale === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                className={`segmented-btn !min-h-[40px] !px-3 text-sm ${active ? 'segmented-btn-active' : ''}`}
                onClick={() => {
                  if (!profile) return
                  document.documentElement.dataset.textScale = opt.id
                  void supabase
                    .from('profiles')
                    .update({ text_scale: opt.id })
                    .eq('id', profile.id)
                    .then(() => void refresh())
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-sm text-ink-soft">Match my love&apos;s theme automatically</span>
          <CuteSwitch
            checked={Boolean((profile as { match_partner_theme?: boolean } | null)?.match_partner_theme)}
            label="Match my love's theme"
            onChange={(next) => {
              if (!profile) return
              void supabase
                .from('profiles')
                .update({ match_partner_theme: next })
                .eq('id', profile.id)
                .then(() => void refresh())
            }}
          />
        </div>
      </section>

      {/* UI-08: Mobile bottom bar 3 middle slots */}
      <section className="card flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold">Phone bottom bar</h2>
          <p className="text-xs text-ink-soft">Pick which 3 places sit between Home and More on your phone.</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((slotIdx) => {
            const options = [
              { id: 'today', label: 'Today' },
              ...MODULES.filter((m) => m.id !== 'settings').map((m) => ({ id: m.id, label: m.shortName || m.name })),
            ]
            return (
              <label key={slotIdx} className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
                Button {slotIdx + 1}
                <select
                  className="field select-cozy !min-h-[40px] !pl-2.5 !pr-8 text-xs"
                  value={mobileSlots[slotIdx] ?? options[0].id}
                  onChange={(e) => {
                    if (!profile) return
                    const next = [...mobileSlots]
                    next[slotIdx] = e.target.value
                    saveMobileNavSlots(profile.id, next)
                    setMobileSlots(next)
                    toast.show({ message: 'Phone bottom bar updated ✨' })
                  }}
                >
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )
          })}
        </div>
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
  const petName = data?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'

  useEffect(() => subscribeInstallPrompt(() => setInstallable(canPromptInstall())), [])

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
      <div className="card flex flex-col gap-2">
        <p className="font-heading text-lg font-semibold">About this corner</p>
        <p className="text-ink-soft">Version {APP_VERSION}</p>
        {standalone && (
          <p className="text-sm text-ink-soft">
            Installed on your home screen ✨
          </p>
        )}
        {!standalone && installable && (
          <button
            type="button"
            className="btn-primary mt-1 self-start !min-h-[44px] text-sm"
            onClick={() => void triggerInstallPrompt()}
          >
            Install app
          </button>
        )}
        <button
          type="button"
          className="btn-soft mt-1 self-start !min-h-[44px] text-sm"
          onClick={() => setTourOpen(true)}
        >
          Take {petName}&apos;s tour again <span aria-hidden="true">🐾</span>
        </button>
        <button
          type="button"
          className="btn-soft mt-1 self-start !min-h-[44px] text-sm"
          onClick={() => {
            const details = formatClientErrorDetails(APP_VERSION)
            void navigator.clipboard?.writeText(details).catch(() => undefined)
          }}
        >
          Copy details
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
        <Link to={PATHS.backup} className="btn-soft group self-start !min-h-[44px] text-sm">
          <span>Open Backup &amp; Export</span>
          <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-75 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  )
}
