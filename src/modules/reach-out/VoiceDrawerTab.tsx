import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { formatPushTitle, sendPushNotice, sendPushTakenBack } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_SECONDS,
  biscuitEmptyCopy,
  formatDuration,
  voiceExtensionFor,
  waveformBarsFor,
  type VoiceNoteRow,
} from '../../lib/reachOut'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { playSoftSound } from '../../lib/sound'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { useVoiceRecorder } from '../../lib/useVoiceRecorder'
import { softHaptic } from '../../lib/world'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 20
const VOICE_COLUMNS =
  'id, created_at, from_id, to_id, storage_path, duration_s, caption, favorited, listened_at, play_count'

export function VoiceDrawerTab() {
  const { profile, other, settings } = useAuth()
  const { data: corner, refresh } = useCornerData()
  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const { show } = useToast()

  const recorder = useVoiceRecorder()
  const [caption, setCaption] = useState('')
  const [fileError, setFileError] = useState('')
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false)
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({})
  const [retriedIds, setRetriedIds] = useState<Record<string, boolean>>({})
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [olderNotes, setOlderNotes] = useState<VoiceNoteRow[]>([])
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const playedSessionRef = useRef<Set<string>>(new Set())
  const draftFormRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!recorder.clip) return
    return scrollPanelIntoView(draftFormRef.current)
  }, [recorder.clip])

  useEffect(() => {
    if (recorder.recording) {
      softHaptic()
    }
  }, [recorder.recording])

  const meId = profile?.id ?? ''
  const loaded = useLoad<{ rows: VoiceNoteRow[]; hasMore: boolean }>(
    async () => {
      if (!meId) return { rows: [], hasMore: false }
      const { data, error } = await supabase
        .from('voice_notes')
        .select(VOICE_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE + 1)
      if (error) throw error
      const list = (data ?? []) as VoiceNoteRow[]
      return {
        rows: list.slice(0, PAGE_SIZE),
        hasMore: list.length > PAGE_SIZE,
      }
    },
    `voice-notes|${meId}`,
  )

  useRealtimeTables(['voice_notes'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const latestNotes = loaded.data?.rows ?? []
  const seenIds = new Set(latestNotes.map((n) => n.id))
  const allNotes = [...latestNotes, ...olderNotes.filter((n) => !seenIds.has(n.id))]
  const hasMore = hasMoreOlder ?? Boolean(loaded.data?.hasMore)
  const visibleNotes = showFavoritesOnly ? allNotes.filter((n) => n.favorited) : allNotes
  const displayError = fileError || recorder.error

  function clearDraft() {
    recorder.clearClip()
    setCaption('')
    setFileError('')
  }

  async function onPickAudioFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFileError('')
    if (!file.type.startsWith('audio/')) {
      setFileError('Please pick an audio file.')
      return
    }
    if (file.size > MAX_VOICE_BYTES) {
      setFileError('That audio clip is bigger than 10 MB.')
      return
    }
    await recorder.setClipFromFile(file)
  }

  async function sendVoiceNote(e: FormEvent) {
    e.preventDefault()
    const clip = recorder.clip
    if (!profile || !other || !clip || busy) return
    setBusy(true)
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const ext = voiceExtensionFor(clip.mimeType)
    const path = `${profile.id}/${id}.${ext}`

    const res = await uploadWithRollback<{ id?: string } | null>({
      bucket: 'voice',
      path,
      file: clip.blob,
      contentType: clip.mimeType || 'audio/webm',
      insertRow: async () =>
        supabase
          .from('voice_notes')
          .insert({
            to_id: other.id,
            storage_path: path,
            duration_s: clip.durationSec,
            caption: caption.trim() || null,
          })
          .select('id')
          .single(),
    })

    setBusy(false)
    if (res.error) {
      show({ message: SAVE_PROBLEM })
      return
    }

    const createdId = (res.data as { id?: string } | null)?.id
    softHaptic()
    playSoftSound('send')
    clearDraft()
    show({ message: `Voice note placed on ${otherName}'s shelf 🎙️` })
    void sendPushNotice({
      type: 'voiceNotes',
      tag: createdId ? `voice-${createdId}` : undefined,
      title: formatPushTitle('voice', myName),
      body: caption.trim() || `${formatDuration(clip.durationSec)} waiting in your drawer.`,
      url: PATHS.voiceNotes,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadAudioUrl(note: VoiceNoteRow, forceRefresh = false) {
    if ((!forceRefresh && signedUrls[note.id]) || loadingAudioId === note.id) return
    setLoadingAudioId(note.id)
    const { data, error } = await supabase.storage.from('voice').createSignedUrl(note.storage_path, 3600)
    setLoadingAudioId(null)
    if (error || !data?.signedUrl) {
      show({ message: "Couldn't load that voice note right now." })
      return
    }
    setSignedUrls((prev) => ({ ...prev, [note.id]: data.signedUrl }))
  }

  function handleAudioError(note: VoiceNoteRow) {
    if (retriedIds[note.id]) return
    setRetriedIds((prev) => ({ ...prev, [note.id]: true }))
    setSignedUrls((prev) => {
      const next = { ...prev }
      delete next[note.id]
      return next
    })
    void loadAudioUrl(note, true)
  }

  async function handlePlay(note: VoiceNoteRow) {
    if (!profile || note.to_id !== profile.id) return
    if (playedSessionRef.current.has(note.id)) return
    playedSessionRef.current.add(note.id)
    try {
      const { error } = await supabase.rpc('mark_voice_note_played', { p_note: note.id })
      if (!error) {
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      // Best-effort read/replay tracking.
    }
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
    playSoftSound('pop')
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
    void sendPushTakenBack({
      type: 'voiceNotes',
      tag: `voice-${note.id}`,
      body: 'A voice note was removed from the shelf',
      url: PATHS.voiceNotes,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const offset = allNotes.length
    const { data, error } = await supabase
      .from('voice_notes')
      .select(VOICE_COLUMNS)
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE)
    setLoadingMore(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const batch = (data ?? []) as VoiceNoteRow[]
    setOlderNotes((prev) => [...prev, ...batch.slice(0, PAGE_SIZE)])
    setHasMoreOlder(batch.length > PAGE_SIZE)
  }

  return (
    <div className="flex flex-col gap-5">
      <ReachOutHeader />

      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Leave a voice note</h2>
          <p className="text-sm text-ink-soft">
            Record up to {MAX_VOICE_SECONDS} seconds right here and tuck it onto the shelf.
          </p>
        </div>

        {/* Screen-reader start/stop announcements only (avoid spamming every second) */}
        <span role="status" aria-live="polite" className="sr-only">
          {recorder.announcement}
        </span>

        {recorder.supported ? (
          <div className="flex flex-wrap items-center gap-3">
            {!recorder.recording ? (
              <button
                type="button"
                disabled={!other || busy || recorder.requesting}
                onClick={() => {
                  void recorder.startRecording()
                }}
                className="btn-primary"
              >
                {recorder.requesting ? 'Opening mic…' : '🎙️ Record voice note'}
              </button>
            ) : (
              <>
                <button type="button" onClick={recorder.stopRecording} className="btn-primary">
                  ⏹ Stop recording
                </button>
                <span aria-live="off" className="inline-flex items-center gap-2 text-sm font-semibold">
                  <span aria-hidden="true" className="voice-pulse inline-block h-3 w-3 rounded-full bg-primary" />
                  {formatDuration(recorder.elapsedSec)} / {formatDuration(MAX_VOICE_SECONDS)}
                </span>
              </>
            )}
          </div>
        ) : (
          <p className="text-sm text-ink-soft">
            In-browser recording isn&apos;t supported here — you can upload a short audio clip (up to 60s) below.
          </p>
        )}

        {displayError && (
          <p role="alert" className="text-sm font-semibold text-primary">
            {displayError}
          </p>
        )}

        {(!recorder.supported || displayError) && !recorder.clip && (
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

        {recorder.clip && (
          <form
            ref={draftFormRef}
            onSubmit={sendVoiceNote}
            className="scroll-panel flex flex-col gap-3 rounded-2xl bg-card2 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Preview ({formatDuration(recorder.clip.durationSec)})</span>
              <button type="button" onClick={clearDraft} className="btn-soft !min-h-[44px] !px-4 text-xs">
                Discard
              </button>
            </div>
            <audio controls src={recorder.clip.url} className="w-full" />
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
          <EmptyState bare title={showFavoritesOnly ? 'No favourite voice notes yet' : 'The voice drawer is empty'}>
            {showFavoritesOnly
              ? 'Tap the heart on any voice note to keep it in favourites.'
              : biscuitEmptyCopy('voice', Number((corner?.day ?? '0').slice(-2)) || 0, petName)}
          </EmptyState>
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {visibleNotes.map((note) => {
                const isMine = note.from_id === profile.id
                const sender = isMine ? 'You' : otherName
                const audioUrl = signedUrls[note.id]
                const unplayed = !isMine && !note.listened_at
                const playCount = note.play_count ?? 0
                const bars = waveformBarsFor(note.id, 24)

                return (
                  <li key={note.id} className="cassette-ribbon flex flex-col gap-2.5 rounded-2xl bg-bg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                          <span>{sender}</span>
                          <span className="rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold">
                            {formatDuration(note.duration_s)}
                          </span>
                          {unplayed && (
                            <span
                              data-unplayed="true"
                              className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-on-primary"
                            >
                              🎧 New
                            </span>
                          )}
                          {playCount > 0 && (
                            <span className="rounded-full bg-done px-2 py-0.5 text-xs font-semibold text-ink">
                              ↻ {playCount} {playCount === 1 ? 'play' : 'plays'}
                            </span>
                          )}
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

                    <div className="flex h-7 items-center gap-1 px-1" aria-hidden="true">
                      {bars.map((h, i) => (
                        <span
                          key={i}
                          className="waveform-bar flex-1 rounded-full"
                          style={{ height: `${Math.round(h * 100)}%` }}
                        />
                      ))}
                    </div>

                    {note.caption && (
                      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-ink">
                        <LinkedText text={note.caption} />
                      </p>
                    )}

                    {audioUrl ? (
                      <audio
                        controls
                        src={audioUrl}
                        onPlay={() => void handlePlay(note)}
                        onError={() => handleAudioError(note)}
                        className="w-full"
                      />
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

            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="btn-soft self-center text-sm"
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  )
}
