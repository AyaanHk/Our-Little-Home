import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDateTimePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { ImageError, compressImage } from '../../lib/image'
import {
  canModifyCapsule,
  capsuleEditMinutesLeft,
  capsuleUnlockPresets,
  countdownLabel,
  type CapsuleRecipient,
  type CapsuleRow,
  type UpcomingCapsuleRow,
} from '../../lib/memories'
import { preferredName } from '../../lib/names'
import { dismissLocalNotification, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_SECONDS,
  earliestCustomDelivery,
  formatDuration,
  localClockParts,
  voiceExtensionFor,
  zonedWallClockToDate,
  type LocalDateTime,
} from '../../lib/reachOut'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { useVoiceRecorder } from '../../lib/useVoiceRecorder'
import { softHaptic } from '../../lib/world'

const CAPSULE_COLUMNS = 'id, created_at, author_id, to, title, body, photo_path, voice_path, unlock_at, opened_at'

interface VaultData {
  capsules: CapsuleRow[]
  upcoming: UpcomingCapsuleRow[]
}

function makeUuid(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function CapsuleVaultTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()
  const recorder = useVoiceRecorder()

  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'

  const [composeOpen, setComposeOpen] = useState(false)
  const [editingCapsule, setEditingCapsule] = useState<CapsuleRow | null>(null)
  const [confirmSealOpen, setConfirmSealOpen] = useState(false)
  const [recipient, setRecipient] = useState<CapsuleRecipient>('both')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [bodyFocused, setBodyFocused] = useState(false)
  const bodyBoxRef = useRef<HTMLDivElement>(null)
  const [unlockMode, setUnlockMode] = useState<string>('1m')
  const [customUnlock, setCustomUnlock] = useState<LocalDateTime>(() => earliestCustomDelivery(timeZone))
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false)
  const [removeExistingVoice, setRemoveExistingVoice] = useState(false)
  const [voiceFileError, setVoiceFileError] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const [viewingCapsule, setViewingCapsule] = useState<CapsuleRow | null>(null)
  const [viewingJustUnsealed, setViewingJustUnsealed] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({})
  const [audioLoadingId, setAudioLoadingId] = useState<string | null>(null)
  const [audioRetriedIds, setAudioRetriedIds] = useState<Record<string, boolean>>({})
  const [nowTick, setNowTick] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (!bodyFocused) return
    const timer = window.setTimeout(() => {
      bodyBoxRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [bodyFocused])

  const loaded = useLoad<VaultData>(
    async () => {
      if (!meId) return { capsules: [], upcoming: [] }
      const [capRes, upRes] = await Promise.all([
        supabase
          .from('capsules')
          .select(CAPSULE_COLUMNS)
          .order('unlock_at', { ascending: false })
          .limit(60),
        supabase.rpc('upcoming_capsules'),
      ])
      if (capRes.error) throw capRes.error
      return {
        capsules: (capRes.data ?? []) as CapsuleRow[],
        upcoming: ((upRes.data ?? []) as UpcomingCapsuleRow[]).sort(
          (a, b) => Date.parse(a.unlock_at) - Date.parse(b.unlock_at),
        ),
      }
    },
    `capsules|${meId}`,
  )

  useRealtimeTables(['capsules'], () => {
    void loaded.reload()
  })

  const presets = useMemo(() => capsuleUnlockPresets(timeZone, new Date()), [timeZone])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const nowDate = new Date(nowTick)
  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const otherRole: 'a' | 'b' = other?.role ?? (profile.role === 'a' ? 'b' : 'a')

  const capsules = loaded.data?.capsules ?? []
  const upcomingRpc = loaded.data?.upcoming ?? []

  const readyToOpen = capsules
    .filter((c) => Date.parse(c.unlock_at) <= nowTick && !c.opened_at)
    .sort((a, b) => Date.parse(a.unlock_at) - Date.parse(b.unlock_at))

  const ownLocked = capsules.filter((c) => c.author_id === meId && Date.parse(c.unlock_at) > nowTick)
  const ownLockedIds = new Set(ownLocked.map((c) => c.id))
  const otherLocked = upcomingRpc.filter((u) => !ownLockedIds.has(u.id))

  const openedArchive = capsules
    .filter((c) => Boolean(c.opened_at))
    .sort((a, b) => Date.parse(b.opened_at ?? b.unlock_at) - Date.parse(a.opened_at ?? a.unlock_at))

  function recipientLabel(to: CapsuleRecipient): string {
    if (to === 'self') return 'For future you'
    if (to === 'both') return 'For both of us'
    if (to === profile?.role) return 'For you'
    return `For ${otherName}`
  }

  function resetComposer() {
    setEditingCapsule(null)
    setConfirmSealOpen(false)
    setRecipient(other ? otherRole : 'self')
    setTitle('')
    setBody('')
    setPhotoFile(null)
    setRemoveExistingPhoto(false)
    setRemoveExistingVoice(false)
    recorder.clearClip()
    setVoiceFileError('')
    setFormError('')
    setUnlockMode('1m')
    setCustomUnlock(earliestCustomDelivery(timeZone))
  }

  function openComposer() {
    resetComposer()
    setComposeOpen(true)
  }

  function openEditComposer(cap: CapsuleRow) {
    setEditingCapsule(cap)
    setConfirmSealOpen(false)
    setRecipient(cap.to)
    setTitle(cap.title ?? '')
    setBody(cap.body ?? '')
    setPhotoFile(null)
    setRemoveExistingPhoto(false)
    setRemoveExistingVoice(false)
    recorder.clearClip()
    setVoiceFileError('')
    setFormError('')
    const local = localClockParts(timeZone, new Date(cap.unlock_at))
    const roundedMin = Math.floor(local.minute / 5) * 5
    setUnlockMode('custom')
    setCustomUnlock({ date: local.date, hour: local.hour, minute: roundedMin })
    setComposeOpen(true)
  }

  function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setFormError('')
    if (!file) {
      setPhotoFile(null)
      return
    }
    if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
      setFormError('Please pick a photo file.')
      return
    }
    setPhotoFile(file)
    setRemoveExistingPhoto(false)
  }

  async function onPickAudioFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setVoiceFileError('')
    if (!file.type.startsWith('audio/')) {
      setVoiceFileError('Please pick an audio file.')
      return
    }
    if (file.size > MAX_VOICE_BYTES) {
      setVoiceFileError('That audio clip is bigger than 10 MB.')
      return
    }
    setRemoveExistingVoice(false)
    await recorder.setClipFromFile(file)
  }

  function validateCapsuleForm(): { trimmedTitle: string; trimmedBody: string; unlockIso: string } | null {
    const trimmedTitle = title.trim()
    const trimmedBody = body.trim()
    const keepingExistingPhoto = Boolean(editingCapsule?.photo_path && !removeExistingPhoto)
    const keepingExistingVoice = Boolean(editingCapsule?.voice_path && !removeExistingVoice)
    if (trimmedTitle.length > 80) {
      setFormError('Please keep the title under 80 characters.')
      return null
    }
    if (trimmedBody.length > 4000) {
      setFormError('Please keep the note under 4,000 characters.')
      return null
    }
    if (!trimmedBody && !photoFile && !recorder.clip && !keepingExistingPhoto && !keepingExistingVoice) {
      setFormError('Write a note, attach a photo, or record a voice clip before sealing.')
      return null
    }
    if (recipient !== 'self' && !other) {
      setFormError('Wait for the other person to join before sending to them.')
      return null
    }

    let unlockIso: string
    if (unlockMode === 'custom') {
      unlockIso = zonedWallClockToDate(
        customUnlock.date,
        customUnlock.hour,
        customUnlock.minute,
        timeZone,
      ).toISOString()
    } else {
      const preset = presets.find((p) => p.id === unlockMode) ?? presets[0]
      unlockIso = preset.iso
    }

    if (Date.parse(unlockIso) <= Date.now()) {
      setFormError('Pick a future date and time to lock this capsule until.')
      return null
    }
    return { trimmedTitle, trimmedBody, unlockIso }
  }

  async function submitCapsule(e: FormEvent) {
    e.preventDefault()
    if (!profile || busy) return
    setFormError('')
    const validated = validateCapsuleForm()
    if (!validated) return

    if (!editingCapsule) {
      // Prompt user with 30-minute edit/delete notice before sealing.
      setConfirmSealOpen(true)
      return
    }

    await persistCapsuleEdit(editingCapsule, validated)
  }

  async function persistNewCapsule() {
    if (!profile || busy) return
    const validated = validateCapsuleForm()
    if (!validated) {
      setConfirmSealOpen(false)
      return
    }
    const { trimmedTitle, trimmedBody, unlockIso } = validated

    setBusy(true)
    setFormError('')
    let uploadedPhotoPath: string | null = null
    let uploadedVoicePath: string | null = null

    try {
      if (photoFile) {
        const compressed = await compressImage(photoFile)
        const path = `capsules/${profile.id}/${makeUuid()}.webp`
        const { error: upErr } = await supabase.storage.from('memories').upload(path, compressed, {
          contentType: 'image/webp',
          upsert: false,
        })
        if (upErr) throw upErr
        uploadedPhotoPath = path
      }

      if (recorder.clip) {
        const ext = voiceExtensionFor(recorder.clip.mimeType)
        const path = `capsules/${profile.id}/${makeUuid()}.${ext}`
        const { error: upErr } = await supabase.storage.from('voice').upload(path, recorder.clip.blob, {
          contentType: recorder.clip.mimeType || 'audio/webm',
          upsert: false,
        })
        if (upErr) throw upErr
        uploadedVoicePath = path
      }

      const { data: inserted, error: insErr } = await supabase
        .from('capsules')
        .insert({
          to: recipient,
          title: trimmedTitle || null,
          body: trimmedBody || null,
          photo_path: uploadedPhotoPath,
          voice_path: uploadedVoicePath,
          unlock_at: unlockIso,
        })
        .select('id')
        .single()

      if (insErr) throw insErr

      const createdId = (inserted as { id?: string } | null)?.id
      softHaptic()
      playSoftSound('chime')
      setComposeOpen(false)
      resetComposer()
      show({ message: `Time capsule sealed until ${formatShortDate(unlockIso, timeZone)} 🔮` })

      if (recipient !== 'self' && createdId) {
        void sendPushNotice({
          type: 'capsules',
          tag: `capsule-${createdId}`,
          title: `🔮 ${myName} sealed a time capsule`,
          body: `It unlocks ${formatShortDate(unlockIso, timeZone)}.`,
          url: PATHS.capsules,
        })
      }

      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      if (uploadedPhotoPath) {
        await supabase.storage.from('memories').remove([uploadedPhotoPath]).catch(() => undefined)
      }
      if (uploadedVoicePath) {
        await supabase.storage.from('voice').remove([uploadedVoicePath]).catch(() => undefined)
      }
      setConfirmSealOpen(false)
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function persistCapsuleEdit(
    cap: CapsuleRow,
    validated: { trimmedTitle: string; trimmedBody: string; unlockIso: string },
  ) {
    if (!profile) return
    if (!canModifyCapsule(cap, profile.id)) {
      setFormError('The 30-minute edit window has closed.')
      return
    }
    const { trimmedTitle, trimmedBody, unlockIso } = validated

    setBusy(true)
    setFormError('')
    let uploadedPhotoPath: string | null = null
    let uploadedVoicePath: string | null = null

    try {
      if (photoFile) {
        const compressed = await compressImage(photoFile)
        const path = `capsules/${profile.id}/${makeUuid()}.webp`
        const { error: upErr } = await supabase.storage.from('memories').upload(path, compressed, {
          contentType: 'image/webp',
          upsert: false,
        })
        if (upErr) throw upErr
        uploadedPhotoPath = path
      }

      if (recorder.clip) {
        const ext = voiceExtensionFor(recorder.clip.mimeType)
        const path = `capsules/${profile.id}/${makeUuid()}.${ext}`
        const { error: upErr } = await supabase.storage.from('voice').upload(path, recorder.clip.blob, {
          contentType: recorder.clip.mimeType || 'audio/webm',
          upsert: false,
        })
        if (upErr) throw upErr
        uploadedVoicePath = path
      }

      const nextPhotoPath = uploadedPhotoPath ?? (removeExistingPhoto ? null : cap.photo_path)
      const nextVoicePath = uploadedVoicePath ?? (removeExistingVoice ? null : cap.voice_path)

      const { error: updErr } = await supabase
        .from('capsules')
        .update({
          to: recipient,
          title: trimmedTitle || null,
          body: trimmedBody || null,
          photo_path: nextPhotoPath,
          voice_path: nextVoicePath,
          unlock_at: unlockIso,
        })
        .eq('id', cap.id)

      if (updErr) throw updErr

      // Remove deleted/replaced attachments from Storage after DB update succeeds.
      if (cap.photo_path && cap.photo_path !== nextPhotoPath) {
        await supabase.storage.from('memories').remove([cap.photo_path]).catch(() => undefined)
      }
      if (cap.voice_path && cap.voice_path !== nextVoicePath) {
        await supabase.storage.from('voice').remove([cap.voice_path]).catch(() => undefined)
      }

      softHaptic()
      setComposeOpen(false)
      resetComposer()
      show({ message: 'Time capsule updated ✨' })
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      if (uploadedPhotoPath) {
        await supabase.storage.from('memories').remove([uploadedPhotoPath]).catch(() => undefined)
      }
      if (uploadedVoicePath) {
        await supabase.storage.from('voice').remove([uploadedVoicePath]).catch(() => undefined)
      }
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function unsealCapsule(cap: CapsuleRow) {
    if (busy) return
    setBusy(true)
    const nowIso = new Date().toISOString()
    const { error } = await supabase.from('capsules').update({ opened_at: nowIso }).eq('id', cap.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('chime')
    setViewingCapsule({ ...cap, opened_at: nowIso })
    setViewingJustUnsealed(true)
    show({ message: 'Time capsule unsealed ✨' })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function deleteSealedCapsule(cap: CapsuleRow) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.from('capsules').delete().eq('id', cap.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    if (cap.photo_path) {
      await supabase.storage.from('memories').remove([cap.photo_path]).catch(() => undefined)
    }
    if (cap.voice_path) {
      await supabase.storage.from('voice').remove([cap.voice_path]).catch(() => undefined)
    }
    setConfirmDeleteId(null)
    void dismissLocalNotification(`capsule-${cap.id}`)
    if (cap.to !== 'self') {
      void sendPushNotice({
        type: 'capsules',
        tag: `capsule-${cap.id}`,
        title: 'Our Little Home',
        body: 'A sealed time capsule was taken back.',
        url: PATHS.capsules,
        renotify: false,
        replace: true,
        keepDeletedSkip: true,
      })
    }
    show({ message: 'Sealed capsule deleted.' })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadVoiceAudio(cap: CapsuleRow, isRetry = false) {
    if (!cap.voice_path) return
    if (isRetry) {
      if (audioRetriedIds[cap.id]) return
      setAudioRetriedIds((prev) => ({ ...prev, [cap.id]: true }))
    }
    setAudioLoadingId(cap.id)
    try {
      const { data, error } = await supabase.storage.from('voice').createSignedUrl(cap.voice_path, 3600)
      if (error || !data?.signedUrl) {
        show({ message: "Couldn't load that voice clip right now." })
        return
      }
      setAudioUrls((prev) => ({ ...prev, [cap.id]: data.signedUrl }))
    } finally {
      setAudioLoadingId(null)
    }
  }

  const displayVoiceError = voiceFileError || recorder.error
  const nothingYet = readyToOpen.length === 0 && ownLocked.length === 0 && otherLocked.length === 0 && openedArchive.length === 0

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold text-ink">🔮 Capsule Vault</h2>
          <p className="text-sm text-ink-soft">
            Seal notes, photos, and voice clips until a future day. Locked by the database itself.
          </p>
        </div>
        <button type="button" className="btn-primary min-h-[44px]" onClick={openComposer}>
          Seal a capsule
        </button>
      </div>

      {nothingYet && !loaded.loading && (
        <EmptyState title="The vault is quiet for now">
          Seal a little note, photo, or voice message for later — Biscuit will guard it safely until unlock day.
        </EmptyState>
      )}

      {/* Ready to open */}
      {readyToOpen.length > 0 && (
        <section aria-label="Ready to open" className="flex flex-col gap-3">
          <h3 className="font-heading text-lg font-semibold text-ink">Ready to open ✨</h3>
          {readyToOpen.map((cap) => {
            const fromMe = cap.author_id === meId
            return (
              <article key={cap.id} className="capsule-ready card flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                      {recipientLabel(cap.to)} · {fromMe ? 'Sealed by you' : `Sealed by ${otherName}`}
                    </p>
                    <h4 className="font-heading text-xl font-semibold text-ink">
                      {cap.title || 'A time capsule is ready'}
                    </h4>
                    <p className="text-xs text-ink-soft">
                      Unlocked {formatShortDate(cap.unlock_at, timeZone)}
                    </p>
                  </div>
                  <span aria-hidden="true" className="text-3xl">
                    ✨
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void unsealCapsule(cap)}
                  className="btn-primary min-h-[44px] self-start"
                >
                  Unseal capsule ✨
                </button>
              </article>
            )
          })}
        </section>
      )}

      {/* Locked countdowns */}
      {(ownLocked.length > 0 || otherLocked.length > 0) && (
        <section aria-label="Locked countdowns" className="flex flex-col gap-3">
          <h3 className="font-heading text-lg font-semibold text-ink">Locked countdowns 🔒</h3>
          <div className="grid gap-3 md:grid-cols-2">
            {ownLocked.map((cap) => {
              const editable = canModifyCapsule(cap, meId, nowDate)
              const minsLeft = editable ? capsuleEditMinutesLeft(cap.created_at, nowDate) : 0
              return (
                <article key={cap.id} className="card flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink-soft">
                        {recipientLabel(cap.to)} · Sealed by you
                      </p>
                      <p className="font-heading text-base font-semibold text-ink">
                        {cap.title || 'Sealed time capsule'}
                      </p>
                      <p className="text-sm font-semibold text-primary">
                        {countdownLabel(cap.unlock_at, nowDate)}
                      </p>
                      <p className="text-xs text-ink-soft">
                        Opens {formatShortDate(cap.unlock_at, timeZone)}
                      </p>
                    </div>
                    <span aria-hidden="true" className="text-2xl">
                      🔒
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {cap.photo_path && <span className="chip text-xs">📷 Photo tucked in</span>}
                    {cap.voice_path && <span className="chip text-xs">🎙️ Voice clip tucked in</span>}
                  </div>
                  {editable ? (
                    <>
                      <p className="text-xs font-semibold text-ink-soft">
                        Editable for {minsLeft} {minsLeft === 1 ? 'min' : 'mins'}
                      </p>
                      {confirmDeleteId === cap.id ? (
                        <div className="mt-1 flex flex-wrap items-center gap-2 rounded-xl bg-bg p-2.5 text-sm">
                          <span className="text-ink-soft">Delete before unlock?</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void deleteSealedCapsule(cap)}
                            className="btn-primary !min-h-[44px] !px-3 text-xs"
                          >
                            Yes, delete
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="btn-soft !min-h-[44px] !px-3 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEditComposer(cap)}
                            className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                          >
                            Edit capsule
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(cap.id)}
                            className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                          >
                            Delete sealed capsule
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="pt-1 text-xs text-ink-soft">Sealed until unlock 🔒</p>
                  )}
                </article>
              )
            })}

            {otherLocked.map((u) => (
              <article key={u.id} className="card flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-ink-soft">
                    From {u.author_id === meId ? 'you' : otherName}
                  </p>
                  <p className="font-heading text-base font-semibold text-ink">Mystery capsule</p>
                  <p className="text-sm font-semibold text-primary">
                    {countdownLabel(u.unlock_at, nowDate)}
                  </p>
                  <p className="text-xs text-ink-soft">
                    Opens {formatShortDate(u.unlock_at, timeZone)}
                  </p>
                </div>
                <span aria-hidden="true" className="text-2xl">
                  🔒
                </span>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Opened archive */}
      {openedArchive.length > 0 && (
        <section aria-label="Opened archive" className="flex flex-col gap-3">
          <h3 className="font-heading text-lg font-semibold text-ink">Opened archive 🔮</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {openedArchive.map((cap) => {
              const fromMe = cap.author_id === meId
              return (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() => {
                    setViewingCapsule(cap)
                    setViewingJustUnsealed(false)
                  }}
                  className="capsule-archive-card card flex min-h-[112px] w-full flex-col gap-2 text-left transition-transform active:scale-[0.99]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-ink-soft">
                      {fromMe ? 'Sealed by you' : `Sealed by ${otherName}`} · {recipientLabel(cap.to)}
                    </p>
                    <span className="chip shrink-0 text-xs">
                      Opened {formatShortDate(cap.opened_at ?? cap.unlock_at, timeZone)}
                    </span>
                  </div>

                  <h4 className="font-heading text-base font-semibold leading-snug text-ink">
                    {cap.title || 'Opened capsule'}
                  </h4>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {cap.photo_path && (
                        <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-xs font-semibold text-ink-soft">
                          📷 Photo
                        </span>
                      )}
                      {cap.voice_path && (
                        <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-xs font-semibold text-ink-soft">
                          🎙️ Voice
                        </span>
                      )}
                    </div>
                    <span className="ml-auto text-xs font-semibold text-primary">Tap to read ✨</span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* Cutesy capsule content popup */}
      <Sheet
        open={Boolean(viewingCapsule)}
        onClose={() => {
          setViewingCapsule(null)
          setViewingJustUnsealed(false)
        }}
        title={viewingCapsule?.title || 'Time capsule'}
        autoFocusField={false}
        size={viewingCapsule?.photo_path ? 'media' : 'default'}
      >
        {viewingCapsule && (
          <div className={`capsule-popup-body flex flex-col gap-4 ${viewingJustUnsealed ? 'capsule-reveal' : ''}`}>
            {viewingJustUnsealed && (
              <div className="capsule-unsealed-pill self-start rounded-full px-3.5 py-1 text-xs font-semibold text-ink">
                ✨ Time capsule unsealed!
              </div>
            )}

            <p className="text-xs font-semibold text-ink-soft">
              {viewingCapsule.author_id === meId ? 'Sealed by you' : `Sealed by ${otherName}`} ·{' '}
              {recipientLabel(viewingCapsule.to)} · Opened{' '}
              {formatShortDate(viewingCapsule.opened_at ?? viewingCapsule.unlock_at, timeZone)}
            </p>

            {viewingCapsule.body && (
              <div className="capsule-letter-box rounded-2xl p-4">
                <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl leading-relaxed text-ink">
                  {viewingCapsule.body}
                </p>
              </div>
            )}

            {viewingCapsule.photo_path && (
              <SignedImage
                bucket="memories"
                path={viewingCapsule.photo_path}
                alt={viewingCapsule.title || 'Time capsule photo'}
                fit="contain"
                expandable
                downloadName={`capsule-${viewingCapsule.id.slice(0, 8)}.webp`}
              />
            )}

            {viewingCapsule.voice_path && (
              <div className="rounded-2xl bg-bg p-3">
                {audioUrls[viewingCapsule.id] ? (
                  <audio
                    controls
                    src={audioUrls[viewingCapsule.id]}
                    aria-label={`Voice message in ${viewingCapsule.title || 'capsule'}`}
                    className="w-full"
                    onError={() => void loadVoiceAudio(viewingCapsule, true)}
                  />
                ) : (
                  <button
                    type="button"
                    disabled={audioLoadingId === viewingCapsule.id}
                    onClick={() => void loadVoiceAudio(viewingCapsule)}
                    className="btn-soft min-h-[44px] text-sm"
                  >
                    {audioLoadingId === viewingCapsule.id ? 'Loading voice clip…' : '🎙️ Play voice clip'}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setViewingCapsule(null)
                setViewingJustUnsealed(false)
              }}
              className="btn-primary min-h-[44px] self-end"
            >
              {viewingJustUnsealed ? 'Keep in archive ✨' : 'Close'}
            </button>
          </div>
        )}
      </Sheet>

      {/* Seal / Edit composer Sheet */}
      <Sheet
        open={composeOpen}
        onClose={() => {
          if (!busy) {
            setComposeOpen(false)
            setConfirmSealOpen(false)
          }
        }}
        title={editingCapsule ? 'Edit sealed capsule' : 'Seal a time capsule'}
        autoFocusField={false}
      >
        <form onSubmit={(e) => void submitCapsule(e)} className="flex flex-col gap-4" data-typing-box="true">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-ink">Who is this for?</legend>
            <div className="flex flex-wrap gap-2">
              {other && (
                <button
                  type="button"
                  aria-pressed={recipient === otherRole}
                  onClick={() => setRecipient(otherRole)}
                  className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${
                    recipient === otherRole ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                  }`}
                >
                  For {otherName}
                </button>
              )}
              {other && (
                <button
                  type="button"
                  aria-pressed={recipient === 'both'}
                  onClick={() => setRecipient('both')}
                  className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${
                    recipient === 'both' ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                  }`}
                >
                  For both of us
                </button>
              )}
              <button
                type="button"
                aria-pressed={recipient === 'self'}
                onClick={() => setRecipient('self')}
                className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${
                  recipient === 'self' ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                }`}
              >
                For future me
              </button>
            </div>
          </fieldset>

          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Title (optional)
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="A tiny label for unlock day"
              className="field min-h-[44px] text-base"
            />
          </label>

          <div ref={bodyBoxRef} className="flex flex-col gap-1" data-typing-box="true">
            <label htmlFor="capsule-body" className="text-sm font-semibold text-ink">
              Message
            </label>
            <div className="relative">
              {!body && !bodyFocused && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-3 font-hand text-xl text-ink-soft"
                >
                  <span className="fake-caret" />
                  Write something for the future…
                </span>
              )}
              <textarea
                id="capsule-body"
                rows={4}
                maxLength={4000}
                value={body}
                onFocus={() => setBodyFocused(true)}
                onBlur={() => setBodyFocused(false)}
                onChange={(e) => setBody(e.target.value)}
                className="field w-full resize-y font-hand text-xl leading-relaxed"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="capsule-photo" className="text-sm font-semibold text-ink">
              {editingCapsule?.photo_path && !removeExistingPhoto ? 'Replace photo (optional)' : 'Attach a photo (optional)'}
            </label>
            {editingCapsule?.photo_path && !removeExistingPhoto && !photoFile && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-bg px-3 py-2 text-xs text-ink-soft">
                <span>📷 Existing photo attached</span>
                <button
                  type="button"
                  onClick={() => setRemoveExistingPhoto(true)}
                  className="min-h-[36px] shrink-0 font-semibold text-primary"
                >
                  Remove photo
                </button>
              </div>
            )}
            <input
              id="capsule-photo"
              type="file"
              accept="image/*,.heic,.heif"
              onChange={onPickPhoto}
              className="text-sm text-ink-soft file:mr-3 file:min-h-[44px] file:rounded-full file:border-0 file:bg-card2 file:px-4 file:text-sm file:font-semibold file:text-ink"
            />
            {photoFile && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-bg px-3 py-2 text-xs text-ink-soft">
                <span className="truncate">📷 {photoFile.name}</span>
                <button
                  type="button"
                  onClick={() => setPhotoFile(null)}
                  className="min-h-[36px] shrink-0 font-semibold text-primary"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 rounded-2xl bg-bg p-3">
            <p className="text-sm font-semibold text-ink">Voice clip (optional, up to {MAX_VOICE_SECONDS}s)</p>
            {editingCapsule?.voice_path && !removeExistingVoice && !recorder.clip && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-card px-3 py-2 text-xs text-ink-soft">
                <span>🎙️ Existing voice clip attached</span>
                <button
                  type="button"
                  onClick={() => setRemoveExistingVoice(true)}
                  className="min-h-[36px] shrink-0 font-semibold text-primary"
                >
                  Remove voice clip
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {recorder.supported && !recorder.recording && (
                <button
                  type="button"
                  disabled={recorder.requesting || busy}
                  onClick={() => void recorder.startRecording()}
                  className="btn-soft min-h-[44px] text-sm"
                >
                  {recorder.requesting ? 'Asking for mic…' : '🎙️ Record voice clip'}
                </button>
              )}
              {recorder.recording && (
                <button
                  type="button"
                  onClick={recorder.stopRecording}
                  className="btn-primary min-h-[44px] text-sm"
                >
                  <span className="voice-pulse mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-on-primary" />
                  Stop ({formatDuration(recorder.elapsedSec)})
                </button>
              )}
              <label className="btn-soft inline-flex min-h-[44px] cursor-pointer items-center text-sm">
                Upload audio
                <input
                  type="file"
                  accept="audio/*"
                  className="sr-only"
                  onChange={(e) => void onPickAudioFile(e)}
                />
              </label>
            </div>
            {recorder.clip && (
              <div className="flex flex-col gap-2 pt-1">
                <audio controls src={recorder.clip.url} aria-label="Recorded voice clip preview" className="w-full" />
                <button
                  type="button"
                  onClick={() => {
                    recorder.clearClip()
                    setVoiceFileError('')
                  }}
                  className="btn-soft min-h-[44px] self-start !px-3 text-xs"
                >
                  Remove voice clip
                </button>
              </div>
            )}
            {displayVoiceError && (
              <p role="alert" className="text-sm font-semibold text-berry">
                {displayVoiceError}
              </p>
            )}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-ink">Unlock when?</legend>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={unlockMode === p.id}
                  onClick={() => setUnlockMode(p.id)}
                  className={`min-h-[44px] rounded-full px-3.5 text-sm font-semibold ${
                    unlockMode === p.id ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={unlockMode === 'custom'}
                onClick={() => setUnlockMode('custom')}
                className={`min-h-[44px] rounded-full px-3.5 text-sm font-semibold ${
                  unlockMode === 'custom' ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                }`}
              >
                Pick a date
              </button>
            </div>
            {unlockMode !== 'custom' && (
              <p className="text-xs text-ink-soft">
                Opens {presets.find((p) => p.id === unlockMode)?.hint}
              </p>
            )}
            {unlockMode === 'custom' && (
              <CozyDateTimePicker
                value={customUnlock}
                timeZone={timeZone}
                onChange={setCustomUnlock}
              />
            )}
          </fieldset>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-berry">
              {formError}
            </p>
          )}

          {confirmSealOpen && !editingCapsule ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-bg p-4" role="region" aria-label="Confirm sealing capsule">
              <p className="text-sm font-semibold text-ink">
                Ready to seal this capsule?
              </p>
              <p className="text-sm text-ink-soft">
                You&apos;ll have 30 minutes after sending to edit or delete it (including removing attachments). After that, it stays sealed until unlock day.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void persistNewCapsule()}
                  className="btn-primary min-h-[44px]"
                >
                  {busy ? 'Sealing…' : 'Confirm & seal 🔒'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmSealOpen(false)}
                  className="btn-soft min-h-[44px]"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="submit" disabled={busy} className="btn-primary min-h-[44px]">
                {busy
                  ? editingCapsule
                    ? 'Saving…'
                    : 'Sealing…'
                  : editingCapsule
                    ? 'Save changes ✨'
                    : 'Seal capsule 🔒'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setComposeOpen(false)}
                className="btn-soft min-h-[44px]"
              >
                Cancel
              </button>
            </div>
          )}
        </form>
      </Sheet>
    </div>
  )
}
