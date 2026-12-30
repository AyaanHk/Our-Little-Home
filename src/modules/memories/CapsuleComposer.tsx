import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { CozyDateTimePicker } from '../../components/CozyDateTimePicker'
import { AudioUploadIcon, CloseIcon, PhotoUploadIcon } from '../../components/CuteIcons'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { ImageError, compressImage, imageExtensionFor, isPhotoFile } from '../../lib/image'
import {
  canModifyCapsule,
  capsuleUnlockPresets,
  type CapsuleRecipient,
  type CapsuleRow,
} from '../../lib/memories'
import { sendPushNotice } from '../../lib/notifications'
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
import { formatShortDateWithYearIfDifferent } from '../../lib/time'
import { useVoiceRecorder } from '../../lib/useVoiceRecorder'
import { DraftRestoredBanner } from '../../components/DraftRestoredBanner'
import { useDraft } from '../../lib/useDraft'
import { softHaptic } from '../../lib/world'

interface CapsuleComposerProps {
  open: boolean
  editingCapsule: CapsuleRow | null
  meId: string
  myName: string
  otherName: string
  otherRole: 'a' | 'b'
  hasOther: boolean
  timeZone: string
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}

export function CapsuleComposer({
  open,
  editingCapsule,
  meId,
  myName,
  otherName,
  otherRole,
  hasOther,
  timeZone,
  onClose,
  onSaved,
}: CapsuleComposerProps) {
  const recorder = useVoiceRecorder()
  const [confirmSealOpen, setConfirmSealOpen] = useState(false)
  const [recipient, setRecipient] = useState<CapsuleRecipient>('both')
  const [title, setTitle] = useState('')
  const [hint, setHint] = useState('')
  const [body, setBody, clearBodyDraft, bodyRestoredAt] = useDraft('capsule-body', '')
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

  const presets = useMemo(() => capsuleUnlockPresets(timeZone, new Date()), [timeZone])
  const stopRef = useRef(recorder.stopRecording)
  stopRef.current = recorder.stopRecording
  const clearClipRef = useRef(recorder.clearClip)
  clearClipRef.current = recorder.clearClip
  const isRecordingRef = useRef(recorder.recording)
  isRecordingRef.current = recorder.recording
  const setBodyRef = useRef(setBody)
  setBodyRef.current = setBody

  // Reset form fields whenever the sheet opens for add or edit.
  useEffect(() => {
    if (!open) {
      // S9: stop the microphone immediately if the composer closes while recording.
      if (isRecordingRef.current) stopRef.current()
      setConfirmSealOpen(false)
      return
    }
    setConfirmSealOpen(false)
    setPhotoFile(null)
    setRemoveExistingPhoto(false)
    setRemoveExistingVoice(false)
    clearClipRef.current()
    setVoiceFileError('')
    setFormError('')

    if (editingCapsule) {
      setRecipient(editingCapsule.to)
      setTitle(editingCapsule.title ?? '')
      setHint((editingCapsule as CapsuleRow & { hint?: string | null }).hint ?? '')
      setBodyRef.current(editingCapsule.body ?? '')
      const local = localClockParts(timeZone, new Date(editingCapsule.unlock_at))
      const roundedMin = Math.floor(local.minute / 5) * 5
      setUnlockMode('custom')
      setCustomUnlock({ date: local.date, hour: local.hour, minute: roundedMin })
    } else {
      setRecipient(hasOther ? otherRole : 'self')
      setTitle('')
      setHint('')
      setUnlockMode('1m')
      setCustomUnlock(earliestCustomDelivery(timeZone))
    }
  }, [open, editingCapsule, hasOther, otherRole, timeZone])

  useEffect(() => {
    if (!bodyFocused) return
    const timer = window.setTimeout(() => {
      bodyBoxRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [bodyFocused])

  function handleClose() {
    if (busy) return
    if (recorder.recording) recorder.stopRecording()
    setConfirmSealOpen(false)
    onClose()
  }

  function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setFormError('')
    if (!file) {
      setPhotoFile(null)
      return
    }
    if (!isPhotoFile(file)) {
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

  function validateForm(): { trimmedTitle: string; trimmedBody: string; unlockIso: string } | null {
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
    if (recipient !== 'self' && !hasOther) {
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

  async function uploadAttachments(): Promise<{ photoPath: string | null; voicePath: string | null }> {
    let photoPath: string | null = null
    let voicePath: string | null = null
    if (photoFile) {
      const compressed = await compressImage(photoFile)
      const ext = imageExtensionFor(compressed)
      const path = `capsules/${meId}/${makeUuid()}.${ext}`
      const { error: upErr } = await supabase.storage.from('memories').upload(path, compressed, {
        contentType: compressed.type || 'image/webp',
        upsert: false,
      })
      if (upErr) throw upErr
      photoPath = path
    }
    if (recorder.clip) {
      const ext = voiceExtensionFor(recorder.clip.mimeType)
      const path = `capsules/${meId}/${makeUuid()}.${ext}`
      const { error: upErr } = await supabase.storage.from('voice').upload(path, recorder.clip.blob, {
        contentType: recorder.clip.mimeType || 'audio/webm',
        upsert: false,
      })
      if (upErr) throw upErr
      voicePath = path
    }
    return { photoPath, voicePath }
  }

  async function submitCapsule(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setFormError('')
    const validated = validateForm()
    if (!validated) return

    if (!editingCapsule) {
      setConfirmSealOpen(true)
      return
    }
    await persistEdit(editingCapsule, validated)
  }

  async function persistNewCapsule() {
    if (busy) return
    const validated = validateForm()
    if (!validated) {
      setConfirmSealOpen(false)
      return
    }
    const { trimmedTitle, trimmedBody, unlockIso } = validated
    setBusy(true)
    setFormError('')
    let uploaded: { photoPath: string | null; voicePath: string | null } = { photoPath: null, voicePath: null }

    try {
      uploaded = await uploadAttachments()
      const { data: inserted, error: insErr } = await supabase
        .from('capsules')
        .insert({
          to: recipient,
          title: trimmedTitle || null,
          hint: hint.trim() || null,
          body: trimmedBody || null,
          photo_path: uploaded.photoPath,
          voice_path: uploaded.voicePath,
          unlock_at: unlockIso,
        })
        .select('id')
        .single()

      if (insErr) throw insErr
      const createdId = (inserted as { id?: string } | null)?.id
      const unlockDisplay = formatShortDateWithYearIfDifferent(unlockIso, timeZone)
      softHaptic()
      playSoftSound('chime')
      setConfirmSealOpen(false)

      if (recipient !== 'self' && createdId) {
        void sendPushNotice({
          type: 'capsules',
          tag: `capsule-${createdId}`,
          title: `🔮 ${myName} sealed a time capsule`,
          body: `It unlocks ${unlockDisplay}.`,
          url: PATHS.capsules,
        })
      }
      await onSaved(`Time capsule sealed until ${unlockDisplay} 🔮`)
    } catch (err) {
      if (uploaded.photoPath) {
        await supabase.storage.from('memories').remove([uploaded.photoPath]).catch(() => undefined)
      }
      if (uploaded.voicePath) {
        await supabase.storage.from('voice').remove([uploaded.voicePath]).catch(() => undefined)
      }
      setConfirmSealOpen(false)
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function persistEdit(
    cap: CapsuleRow,
    validated: { trimmedTitle: string; trimmedBody: string; unlockIso: string },
  ) {
    if (!canModifyCapsule(cap, meId)) {
      setFormError('The 30-minute edit window has closed.')
      return
    }
    const { trimmedTitle, trimmedBody, unlockIso } = validated
    setBusy(true)
    setFormError('')
    let uploaded: { photoPath: string | null; voicePath: string | null } = { photoPath: null, voicePath: null }

    try {
      uploaded = await uploadAttachments()
      const nextPhotoPath = uploaded.photoPath ?? (removeExistingPhoto ? null : cap.photo_path)
      const nextVoicePath = uploaded.voicePath ?? (removeExistingVoice ? null : cap.voice_path)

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

      if (cap.photo_path && cap.photo_path !== nextPhotoPath) {
        await supabase.storage.from('memories').remove([cap.photo_path]).catch(() => undefined)
      }
      if (cap.voice_path && cap.voice_path !== nextVoicePath) {
        await supabase.storage.from('voice').remove([cap.voice_path]).catch(() => undefined)
      }

      softHaptic()
      await onSaved('Time capsule updated ✨')
    } catch (err) {
      if (uploaded.photoPath) {
        await supabase.storage.from('memories').remove([uploaded.photoPath]).catch(() => undefined)
      }
      if (uploaded.voicePath) {
        await supabase.storage.from('voice').remove([uploaded.voicePath]).catch(() => undefined)
      }
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  const displayVoiceError = voiceFileError || recorder.error
  const localHour = localClockParts(timeZone, new Date()).hour
  const isNightTime = localHour >= 22 || localHour < 5

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title={editingCapsule ? 'Edit sealed capsule' : 'Seal a time capsule'}
      autoFocusField={false}
    >
      <form onSubmit={(e) => void submitCapsule(e)} className="flex flex-col gap-4" data-typing-box="true">
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-ink">Who is this for?</legend>
          <div className={`segmented-tray grid ${hasOther ? 'grid-cols-3' : 'grid-cols-1'}`}>
            {hasOther && (
              <button
                type="button"
                aria-pressed={recipient === otherRole}
                onClick={() => setRecipient(otherRole)}
                className={`segmented-btn !min-h-[40px] !px-2 text-xs sm:text-sm ${
                  recipient === otherRole ? 'segmented-btn-active' : ''
                }`}
              >
                For {otherName}
              </button>
            )}
            {hasOther && (
              <button
                type="button"
                aria-pressed={recipient === 'both'}
                onClick={() => setRecipient('both')}
                className={`segmented-btn !min-h-[40px] !px-2 text-xs sm:text-sm ${
                  recipient === 'both' ? 'segmented-btn-active' : ''
                }`}
              >
                For both of us
              </button>
            )}
            <button
              type="button"
              aria-pressed={recipient === 'self'}
              onClick={() => setRecipient('self')}
              className={`segmented-btn !min-h-[40px] !px-2 text-xs sm:text-sm ${
                recipient === 'self' ? 'segmented-btn-active' : ''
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

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Public hint (optional)
          <input
            type="text"
            maxLength={120}
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            placeholder="A tiny clue visible while it stays sealed…"
            className="field min-h-[44px] text-sm"
          />
        </label>

        <DraftRestoredBanner
          restoredAt={editingCapsule ? null : bodyRestoredAt}
          onStartFresh={clearBodyDraft}
        />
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
          <label htmlFor="capsule-photo" className="file-drop-pill text-sm font-semibold text-ink">
            <PhotoUploadIcon className="h-5 w-5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate">
              {photoFile ? photoFile.name : 'Choose a photo to seal inside'}
            </span>
            <input
              id="capsule-photo"
              type="file"
              accept="image/*,.heic,.heif"
              onChange={onPickPhoto}
              className="sr-only"
            />
          </label>
          {photoFile && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-bg px-3 py-2 text-xs text-ink-soft">
              <span className="truncate">📷 {photoFile.name}</span>
              <button
                type="button"
                onClick={() => setPhotoFile(null)}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1 font-semibold text-primary"
              >
                <CloseIcon className="h-3.5 w-3.5" />
                <span>Remove</span>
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
            <label className="btn-soft inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 text-sm">
              <AudioUploadIcon className="h-4 w-4 shrink-0" />
              <span>Upload audio</span>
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
            <p role="alert" className="text-sm font-semibold text-primary">
              {displayVoiceError}
            </p>
          )}
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-ink">Unlock when?</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={unlockMode === p.id}
                onClick={() => setUnlockMode(p.id)}
                className={`pill !min-h-[42px] !px-3 text-xs font-semibold sm:text-sm ${
                  unlockMode === p.id ? 'pill-active' : ''
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={unlockMode === 'custom'}
              onClick={() => setUnlockMode('custom')}
              className={`pill !min-h-[42px] !px-3 text-xs font-semibold sm:text-sm ${
                unlockMode === 'custom' ? 'pill-active' : ''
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
          <p role="alert" className="text-sm font-semibold text-primary">
            {formError}
          </p>
        )}

        {confirmSealOpen && !editingCapsule ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-line bg-bg p-4" role="region" aria-label="Confirm sealing capsule">
            <p className="text-sm font-semibold text-ink">Ready to seal this capsule?</p>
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
                {busy ? 'Tucking it in…' : isNightTime ? 'Seal it and say goodnight 🌙' : 'Confirm & seal 🔒'}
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
                ? 'Tucking it in…'
                : editingCapsule
                  ? 'Save changes ✨'
                  : 'Seal capsule 🔒'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleClose}
              className="btn-soft min-h-[44px]"
            >
              Cancel
            </button>
          </div>
        )}
      </form>
    </Sheet>
  )
}
