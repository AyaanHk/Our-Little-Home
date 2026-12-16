import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushDismiss, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_SECONDS,
  formatDuration,
  pickVoiceMimeType,
  voiceExtensionFor,
  type VoiceNoteRow,
} from '../../lib/reachOut'
import { supabase } from '../../lib/supabase'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

function supportsMediaRecorder(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  )
}

export function VoiceDrawerTab() {
  const { profile, other } = useAuth()
  const { refresh, realtimeTick } = useCornerData()
  const { show } = useToast()

  const [recording, setRecording] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [draftBlob, setDraftBlob] = useState<Blob | null>(null)
  const [draftUrl, setDraftUrl] = useState<string | null>(null)
  const [draftDuration, setDraftDuration] = useState(1)
  const [draftExt, setDraftExt] = useState('webm')
  const [caption, setCaption] = useState('')
  const [micError, setMicError] = useState('')
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false)
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({})
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedAtRef = useRef<number>(0)
  const timerRef = useRef<number | null>(null)
  const draftFormRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!draftBlob || !draftUrl) return
    return scrollPanelIntoView(draftFormRef.current)
  }, [draftBlob, draftUrl])

  const meId = profile?.id ?? ''
  const loaded = useLoad<VoiceNoteRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('voice_notes')
        .select('id, created_at, from_id, to_id, storage_path, duration_s, caption, favorited')
        .order('created_at', { ascending: false })
        .limit(40)
      if (error) throw error
      return (data ?? []) as VoiceNoteRow[]
    },
    `voice-notes|${meId}`,
  )

  useEffect(() => {
    if (realtimeTick > 0) void loaded.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeTick])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      if (draftUrl) URL.revokeObjectURL(draftUrl)
    }
  }, [draftUrl])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const canRecord = supportsMediaRecorder()
  const allNotes = loaded.data ?? []
  const visibleNotes = showFavoritesOnly ? allNotes.filter((n) => n.favorited) : allNotes

  function clearDraft() {
    if (draftUrl) URL.revokeObjectURL(draftUrl)
    setDraftBlob(null)
    setDraftUrl(null)
    setDraftDuration(1)
    setCaption('')
    setMicError('')
  }

  function stopTracks() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }

  async function startRecording() {
    if (!other || recording || busy) return
    clearDraft()
    setMicError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const { mimeType, extension } = pickVoiceMimeType((m) => MediaRecorder.isTypeSupported(m))
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      recorderRef.current = recorder
      chunksRef.current = []
      setDraftExt(extension)

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      recorder.onstop = () => {
        stopTracks()
        setRecording(false)
        const recordedMime = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type: recordedMime })
        const sec = Math.min(
          MAX_VOICE_SECONDS,
          Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)),
        )
        setDraftBlob(blob)
        setDraftExt(voiceExtensionFor(recordedMime))
        setDraftDuration(sec)
        setDraftUrl(URL.createObjectURL(blob))
      }

      startedAtRef.current = Date.now()
      setElapsedSec(0)
      setRecording(true)
      recorder.start()
      softHaptic()

      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - startedAtRef.current) / 1000)
        setElapsedSec(Math.min(MAX_VOICE_SECONDS, secs))
        if (secs >= MAX_VOICE_SECONDS) {
          recorder.stop()
        }
      }, 250)
    } catch {
      stopTracks()
      setRecording(false)
      setMicError("Microphone isn't available here — you can upload a short audio clip below instead.")
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
  }

  async function onPickAudioFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setMicError('')
    if (!file.type.startsWith('audio/')) {
      setMicError('Please pick an audio file.')
      return
    }
    if (file.size > MAX_VOICE_BYTES) {
      setMicError('That audio clip is bigger than 10 MB.')
      return
    }
    clearDraft()
    const url = URL.createObjectURL(file)
    let dur = 15
    try {
      dur = await new Promise<number>((resolve) => {
        const audio = new Audio(url)
        audio.onloadedmetadata = () => {
          resolve(Number.isFinite(audio.duration) ? Math.round(audio.duration) : 15)
        }
        audio.onerror = () => resolve(15)
      })
    } catch {
      dur = 15
    }
    if (dur > MAX_VOICE_SECONDS) {
      URL.revokeObjectURL(url)
      setMicError(`Voice notes can be up to ${MAX_VOICE_SECONDS} seconds long.`)
      return
    }
    setDraftBlob(file)
    setDraftUrl(url)
    setDraftDuration(Math.max(1, Math.min(MAX_VOICE_SECONDS, dur)))
    setDraftExt(voiceExtensionFor(file.type))
  }

  async function sendVoiceNote(e: FormEvent) {
    e.preventDefault()
    if (!profile || !other || !draftBlob || busy) return
    setBusy(true)
    const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const path = `${profile.id}/${id}.${draftExt}`

    const { error: uploadErr } = await supabase.storage
      .from('voice')
      .upload(path, draftBlob, { contentType: draftBlob.type || 'audio/webm', upsert: false })
    if (uploadErr) {
      setBusy(false)
      show({ message: SAVE_PROBLEM })
      return
    }

    const insertQuery = supabase.from('voice_notes').insert({
      to_id: other.id,
      storage_path: path,
      duration_s: draftDuration,
      caption: caption.trim() || null,
    })
    const insertRes = (
      typeof (insertQuery as { select?: unknown })?.select === 'function'
        ? await insertQuery.select('id').single()
        : await insertQuery
    ) as { data?: { id?: string } | null; error: { message?: string } | null }
    const insertErr = insertRes.error
    const createdId = insertRes.data?.id
    setBusy(false)

    if (insertErr) {
      await supabase.storage.from('voice').remove([path])
      show({ message: SAVE_PROBLEM })
      return
    }

    softHaptic()
    clearDraft()
    show({ message: `Voice note placed on ${otherName}'s shelf 🎙️` })
    void sendPushNotice({
      type: 'voiceNotes',
      tag: createdId ? `voice-${createdId}` : undefined,
      title: `${myName} left you a voice note 🎙️`,
      body: caption.trim() || `${formatDuration(draftDuration)} waiting in your drawer.`,
      url: PATHS.voiceNotes,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadAudioUrl(note: VoiceNoteRow) {
    if (signedUrls[note.id] || loadingAudioId === note.id) return
    setLoadingAudioId(note.id)
    const { data, error } = await supabase.storage.from('voice').createSignedUrl(note.storage_path, 3600)
    setLoadingAudioId(null)
    if (error || !data?.signedUrl) {
      show({ message: "Couldn't load that voice note right now." })
      return
    }
    setSignedUrls((prev) => ({ ...prev, [note.id]: data.signedUrl }))
  }

  async function toggleFavorite(note: VoiceNoteRow) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase
      .from('voice_notes')
      .update({ favorited: !note.favorited })
      .eq('id', note.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    await loaded.reload()
  }

  async function deleteVoiceNote(note: VoiceNoteRow) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.from('voice_notes').delete().eq('id', note.id)
    if (error) {
      setBusy(false)
      show({ message: SAVE_PROBLEM })
      return
    }
    await supabase.storage.from('voice').remove([note.storage_path])
    setBusy(false)
    setConfirmDeleteId(null)
    show({ message: 'Voice note removed ☁️' })
    void sendPushDismiss(`voice-${note.id}`)
    await Promise.all([loaded.reload(), refresh()])
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Leave a voice note</h2>
          <p className="text-sm text-ink-soft">
            Record up to {MAX_VOICE_SECONDS} seconds right here and tuck it onto the shelf.
          </p>
        </div>

        {canRecord ? (
          <div className="flex flex-wrap items-center gap-3">
            {!recording ? (
              <button
                type="button"
                disabled={!other || busy}
                onClick={() => void startRecording()}
                className="btn-primary"
              >
                🎙️ Record voice note
              </button>
            ) : (
              <>
                <button type="button" onClick={stopRecording} className="btn-primary">
                  ⏹ Stop recording
                </button>
                <span role="status" aria-live="polite" className="inline-flex items-center gap-2 text-sm font-semibold">
                  <span aria-hidden="true" className="voice-pulse inline-block h-3 w-3 rounded-full bg-primary" />
                  {formatDuration(elapsedSec)} / {formatDuration(MAX_VOICE_SECONDS)}
                </span>
              </>
            )}
          </div>
        ) : (
          <p className="text-sm text-ink-soft">
            In-browser recording isn&apos;t supported here — you can upload a short audio clip (up to 60s) below.
          </p>
        )}

        {micError && (
          <p role="alert" className="text-sm font-semibold text-primary">
            {micError}
          </p>
        )}

        {(!canRecord || micError) && !draftBlob && (
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Upload audio clip (up to 60s, max 10 MB)
            <input
              type="file"
              accept="audio/*"
              disabled={!other || busy}
              onChange={(e) => void onPickAudioFile(e)}
              className="field py-2 text-sm"
            />
          </label>
        )}

        {draftBlob && draftUrl && (
          <form
            ref={draftFormRef}
            onSubmit={sendVoiceNote}
            className="scroll-panel flex flex-col gap-3 rounded-2xl bg-card2 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Preview ({formatDuration(draftDuration)})</span>
              <button type="button" onClick={clearDraft} className="btn-soft !min-h-[44px] !px-4 text-xs">
                Discard
              </button>
            </div>
            <audio controls src={draftUrl} className="w-full" />
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Caption (optional)
              <input
                className="field"
                maxLength={140}
                placeholder="A little label for the shelf…"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
            </label>
            <button type="submit" disabled={busy} className="btn-primary self-start">
              {busy ? 'Sending…' : 'Send voice note 🎙️'}
            </button>
          </form>
        )}
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Voice shelf</h2>
          <div className="flex gap-2">
            <button
              type="button"
              aria-pressed={!showFavoritesOnly}
              onClick={() => setShowFavoritesOnly(false)}
              className={`btn-soft !min-h-[44px] !px-4 text-sm ${!showFavoritesOnly ? '!bg-primary !text-on-primary' : ''}`}
            >
              All
            </button>
            <button
              type="button"
              aria-pressed={showFavoritesOnly}
              onClick={() => setShowFavoritesOnly(true)}
              className={`btn-soft !min-h-[44px] !px-4 text-sm ${showFavoritesOnly ? '!bg-primary !text-on-primary' : ''}`}
            >
              Favourites ⭐
            </button>
          </div>
        </div>

        {loaded.loading && !loaded.data ? (
          <div className="h-24 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
        ) : visibleNotes.length === 0 ? (
          <EmptyState title={showFavoritesOnly ? 'No favourite voice notes yet' : 'The voice drawer is empty'}>
            {showFavoritesOnly
              ? 'Tap the heart on any voice note to keep it in favourites.'
              : 'Record a quick hello above to leave the first voice note.'}
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-3">
            {visibleNotes.map((note) => {
              const isMine = note.from_id === profile.id
              const sender = isMine ? 'You' : otherName
              const audioUrl = signedUrls[note.id]
              return (
                <li key={note.id} className="flex flex-col gap-2 rounded-2xl bg-bg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">
                        {sender}{' '}
                        <span className="ml-1 rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold">
                          {formatDuration(note.duration_s)}
                        </span>
                      </p>
                      <p className="text-xs text-ink-soft">{whenLabel(note.created_at, profile.timezone)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={note.favorited}
                        aria-label={note.favorited ? 'Remove from favourites' : 'Add to favourites'}
                        disabled={busy}
                        onClick={() => void toggleFavorite(note)}
                        className="btn-soft !min-h-[44px] !px-3 text-sm"
                      >
                        {note.favorited ? '💗 Saved' : '🤍 Save'}
                      </button>
                      {isMine && confirmDeleteId !== note.id && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(note.id)}
                          className="btn-soft !min-h-[44px] !px-3 text-xs"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>

                  {note.caption && <p className="text-sm text-ink">{note.caption}</p>}

                  {audioUrl ? (
                    <audio controls src={audioUrl} className="w-full" />
                  ) : (
                    <button
                      type="button"
                      disabled={loadingAudioId === note.id}
                      onClick={() => void loadAudioUrl(note)}
                      className="btn-soft self-start !min-h-[44px] !px-4 text-sm"
                    >
                      {loadingAudioId === note.id ? 'Loading…' : '▶ Listen'}
                    </button>
                  )}

                  {isMine && confirmDeleteId === note.id && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-ink-soft">Delete this voice note?</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void deleteVoiceNote(note)}
                        className="btn-primary !min-h-[44px] !px-4 text-xs"
                      >
                        Yes, delete
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(null)}
                        className="btn-soft !min-h-[44px] !px-4 text-xs"
                      >
                        Keep
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
