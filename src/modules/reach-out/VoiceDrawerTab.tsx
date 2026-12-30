import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { AudioUploadIcon, PauseIcon, PlayIcon, RefreshIcon, StopIcon } from '../../components/CuteIcons'
import { DraftRestoredBanner } from '../../components/DraftRestoredBanner'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { ReactionBar } from '../../components/ReactionBar'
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
import { fetchReactionsForTargets, type ReactionRow } from '../../lib/reactions'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { playSoftSound } from '../../lib/sound'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useDraft } from '../../lib/useDraft'
import { useLoad } from '../../lib/useLoad'
import { useVoiceRecorder } from '../../lib/useVoiceRecorder'
import { clearVoiceDraft, loadVoiceDraft, saveVoiceDraft, type VoiceDraftRecord } from '../../lib/voiceDraftStore'
import { softHaptic } from '../../lib/world'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 20
const VOICE_COLUMNS =
  'id, created_at, from_id, to_id, storage_path, duration_s, caption, favorited, listened_at, play_count, peaks'

export function VoiceDrawerTab() {
  const { profile, other, settings } = useAuth()
  const { data: corner, refresh } = useCornerData()
  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const { show } = useToast()

  const recorder = useVoiceRecorder()
  const [caption, setCaption, clearCaptionDraft, captionRestoredAt] = useDraft('voice-caption', '')
  const [restoredDraft, setRestoredDraft] = useState<(VoiceDraftRecord & { url: string }) | null>(null)
  const [fileError, setFileError] = useState('')
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false)
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({})
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [progressById, setProgressById] = useState<Record<string, number>>({})
  const [rateById, setRateById] = useState<Record<string, 1 | 1.5>>({})
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null)
  const [retriedIds, setRetriedIds] = useState<Record<string, boolean>>({})
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [reactionsMap, setReactionsMap] = useState<Map<string, ReactionRow[]>>(new Map())
  const [busy, setBusy] = useState(false)

  const [olderNotes, setOlderNotes] = useState<VoiceNoteRow[]>([])
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({})
  const playedSessionRef = useRef<Set<string>>(new Set())
  const draftFormRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!recorder.clip) return
    return scrollPanelIntoView(draftFormRef.current)
  }, [recorder.clip])

  const meId = profile?.id ?? ''
  useEffect(() => {
    if (!meId || !recorder.clip) return
    void saveVoiceDraft(meId, {
      blob: recorder.clip.blob,
      durationS: recorder.clip.durationSec,
      caption,
      savedAt: new Date().toISOString(),
    })
  }, [meId, recorder.clip, caption])

  // C-05: Surface any saved voice draft so the user can replay, send, or discard it.
  useEffect(() => {
    if (!meId || recorder.clip) return
    let active = true
    let createdUrl: string | null = null
    void loadVoiceDraft(meId).then((draft) => {
      if (!active || !draft || !draft.blob) return
      createdUrl = URL.createObjectURL(draft.blob)
      setRestoredDraft({ ...draft, url: createdUrl })
      if (!caption && draft.caption) setCaption(draft.caption)
    })
    return () => {
      active = false
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meId])

  useEffect(() => {
    if (recorder.recording) {
      softHaptic()
    }
  }, [recorder.recording])

  const loaded = useLoad<{ rows: VoiceNoteRow[]; hasMore: boolean }>(
    async () => {
      if (!meId) return { rows: [], hasMore: false }
      let q = supabase
        .from('voice_notes')
        .select(VOICE_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE + 1)
      if (showFavoritesOnly) {
        q = q.eq('favorited', true)
      }
      const { data, error } = await q
      if (error) throw error
      const list = (data ?? []) as VoiceNoteRow[]
      return {
        rows: list.slice(0, PAGE_SIZE),
        hasMore: list.length > PAGE_SIZE,
      }
    },
    `voice-notes|${meId}|${showFavoritesOnly ? 'fav' : 'all'}`,
  )

  useRealtimeTables(['voice_notes', 'reactions'], () => {
    void loaded.reload()
  })

  const latestNotes = loaded.data?.rows ?? []
  const noteIdsKey = latestNotes.map((n) => n.id).join(',')
  useEffect(() => {
    const ids = noteIdsKey ? noteIdsKey.split(',') : []
    if (ids.length === 0) return
    void fetchReactionsForTargets('voice_notes', ids).then((map) => setReactionsMap(map))
  }, [noteIdsKey])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'your love')
  const myName = preferredName(profile, 'You')
  const seenIds = new Set(latestNotes.map((n) => n.id))
  const allNotes = showFavoritesOnly
    ? latestNotes
    : [...latestNotes, ...olderNotes.filter((n) => !seenIds.has(n.id))]
  const hasMore = hasMoreOlder ?? Boolean(loaded.data?.hasMore)
  const displayError = fileError || recorder.error

  function clearDraft() {
    recorder.clearClip()
    clearCaptionDraft()
    setRestoredDraft(null)
    void clearVoiceDraft(meId)
    setFileError('')
  }

  const handleReactionChange = (targetId: string, updated: ReactionRow | null, userId: string) => {
    setReactionsMap((prev) => {
      const next = new Map(prev)
      const list = (next.get(targetId) ?? []).filter((r) => r.user_id !== userId)
      if (updated) list.push(updated)
      next.set(targetId, list)
      return next
    })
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

  async function sendVoiceNote(e: FormEvent, draftOverride?: VoiceDraftRecord) {
    e.preventDefault()
    const blob = draftOverride?.blob ?? recorder.clip?.blob
    const durationSec = draftOverride?.durationS ?? recorder.clip?.durationSec ?? 1
    const mimeType = draftOverride ? draftOverride.blob.type || 'audio/webm' : recorder.clip?.mimeType || 'audio/webm'
    const peaks = draftOverride ? undefined : recorder.clip?.peaks
    if (!profile || !other || !blob || busy) return
    setBusy(true)
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const ext = voiceExtensionFor(mimeType)
    const path = `${profile.id}/${id}.${ext}`

    const res = await uploadWithRollback<{ id?: string } | null>({
      bucket: 'voice',
      path,
      file: blob,
      contentType: mimeType,
      insertRow: async () =>
        supabase
          .from('voice_notes')
          .insert({
            to_id: other.id,
            storage_path: path,
            duration_s: durationSec,
            caption: caption.trim() || null,
            peaks: peaks && peaks.length > 0 ? peaks : null,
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
    // S-27: Neutral notification copy — never reveal caption text in push alerts.
    void sendPushNotice({
      type: 'voiceNotes',
      tag: createdId ? `voice-${createdId}` : undefined,
      title: formatPushTitle('voice', myName),
      body: `A little note in ${myName}'s voice is waiting 🎙️`,
      url: PATHS.voiceNotes,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function ensureAudioAndTogglePlay(note: VoiceNoteRow) {
    const existingEl = audioRefs.current[note.id]
    if (playingId === note.id && existingEl && !existingEl.paused) {
      existingEl.pause()
      setPlayingId(null)
      return
    }

    // Pause any other playing note
    if (playingId && playingId !== note.id) {
      audioRefs.current[playingId]?.pause()
    }

    let url = signedUrls[note.id]
    if (!url) {
      setLoadingAudioId(note.id)
      const { data, error } = await supabase.storage.from('voice').createSignedUrl(note.storage_path, 3600)
      setLoadingAudioId(null)
      if (error || !data?.signedUrl) {
        show({ message: "Couldn't load that voice note right now." })
        return
      }
      url = data.signedUrl
      setSignedUrls((prev) => ({ ...prev, [note.id]: url! }))
      window.setTimeout(() => {
        const el = audioRefs.current[note.id]
        if (!el) return
        el.playbackRate = rateById[note.id] ?? 1
        const playRes = el.play()
        if (playRes && typeof playRes.then === 'function') {
          void playRes.then(() => setPlayingId(note.id)).catch(() => undefined)
        }
      }, 60)
    } else if (existingEl) {
      existingEl.playbackRate = rateById[note.id] ?? 1
      const playRes = existingEl.play()
      if (playRes && typeof playRes.then === 'function') {
        void playRes.then(() => setPlayingId(note.id)).catch(() => undefined)
      }
    }
  }

  function handleAudioError(note: VoiceNoteRow) {
    if (retriedIds[note.id]) return
    setRetriedIds((prev) => ({ ...prev, [note.id]: true }))
    setSignedUrls((prev) => {
      const next = { ...prev }
      delete next[note.id]
      return next
    })
    void supabase.storage
      .from('voice')
      .createSignedUrl(note.storage_path, 3600)
      .then(({ data, error }) => {
        if (!error && data?.signedUrl) {
          setSignedUrls((prev) => ({ ...prev, [note.id]: data.signedUrl }))
        }
      })
  }

  function cycleSpeed(noteId: string) {
    const next: 1 | 1.5 = (rateById[noteId] ?? 1) === 1 ? 1.5 : 1
    setRateById((prev) => ({ ...prev, [noteId]: next }))
    const el = audioRefs.current[noteId]
    if (el) el.playbackRate = next
  }

  async function handlePlay(note: VoiceNoteRow) {
    setPlayingId(note.id)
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
      setConfirmDeleteId(null)
      if (error.message?.toLowerCase().includes('keeping this voice note')) {
        show({ message: `${otherName} is keeping this one 💗` })
      } else {
        show({ message: SAVE_PROBLEM })
      }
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
    const last = allNotes[allNotes.length - 1]
    let q = supabase
      .from('voice_notes')
      .select(VOICE_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE + 1)
    if (showFavoritesOnly) q = q.eq('favorited', true)
    if (last) q = q.lt('created_at', last.created_at)
    const { data, error } = await q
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

        <span role="status" aria-live="polite" className="sr-only">
          {recorder.announcement}
        </span>

        {restoredDraft && !recorder.clip && (
          <div className="flex flex-col gap-2 rounded-2xl border border-paper-line bg-paper-tint p-4">
            <p className="text-sm font-semibold text-ink">
              We saved your unfinished voice note ({formatDuration(restoredDraft.durationS)}) 💗
            </p>
            <audio controls src={restoredDraft.url} className="w-full" />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !other}
                onClick={(e) => void sendVoiceNote(e as unknown as FormEvent, restoredDraft)}
                className="btn-primary text-xs"
              >
                Send it now 🎙️
              </button>
              <button type="button" onClick={clearDraft} className="btn-soft text-xs">
                Discard
              </button>
            </div>
          </div>
        )}

        {recorder.supported ? (
          <div className="flex flex-wrap items-center gap-3">
            {!recorder.recording ? (
              <button
                type="button"
                disabled={!other || busy || recorder.requesting}
                onClick={() => void recorder.startRecording()}
                className="btn-primary"
              >
                {recorder.requesting ? 'Opening mic…' : '🎙️ Record voice note'}
              </button>
            ) : (
              <>
                <button type="button" onClick={recorder.stopRecording} className="btn-primary">
                  <StopIcon className="h-4 w-4" />
                  <span>Stop recording</span>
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
          <label className="file-drop-pill text-sm font-semibold text-ink">
            <AudioUploadIcon className="h-5 w-5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              Upload audio clip <span className="font-normal text-ink-soft">(up to 60s, max 10 MB)</span>
            </span>
            <input
              type="file"
              accept="audio/*"
              disabled={!other || busy}
              onChange={(e) => void onPickAudioFile(e)}
              className="sr-only"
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
            <DraftRestoredBanner restoredAt={captionRestoredAt} onStartFresh={clearCaptionDraft} />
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
          <div className="segmented-tray inline-grid grid-cols-2" role="group" aria-label="Filter voice notes">
            <button
              type="button"
              aria-pressed={!showFavoritesOnly}
              onClick={() => {
                setOlderNotes([])
                setHasMoreOlder(null)
                setShowFavoritesOnly(false)
              }}
              className={`segmented-btn !px-4 ${!showFavoritesOnly ? 'segmented-btn-active' : ''}`}
            >
              All
            </button>
            <button
              type="button"
              aria-pressed={showFavoritesOnly}
              onClick={() => {
                setOlderNotes([])
                setHasMoreOlder(null)
                setShowFavoritesOnly(true)
              }}
              className={`segmented-btn !px-4 ${showFavoritesOnly ? 'segmented-btn-active' : ''}`}
            >
              Saved ⭐
            </button>
          </div>
        </div>

        {loaded.loading && !loaded.data ? (
          <div className="h-24 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
        ) : allNotes.length === 0 ? (
          <EmptyState bare title={showFavoritesOnly ? 'No saved voice notes yet' : 'The voice drawer is empty'}>
            {showFavoritesOnly
              ? 'Tap Save on any voice note to keep it right here.'
              : biscuitEmptyCopy('voice', Number((corner?.day ?? '0').slice(-2)) || 0, petName)}
          </EmptyState>
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {allNotes.map((note) => {
                const isMine = note.from_id === profile.id
                const sender = isMine ? 'You' : otherName
                const audioUrl = signedUrls[note.id]
                const unplayed = !isMine && !note.listened_at
                const playCount = note.play_count ?? 0
                const bars =
                  Array.isArray(note.peaks) && note.peaks.length > 0
                    ? note.peaks.map((p) => Math.max(0.08, Math.min(1, p / 100)))
                    : waveformBarsFor(note.id, 24)
                const progress = progressById[note.id] ?? 0
                const isPlaying = playingId === note.id
                const rate = rateById[note.id] ?? 1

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
                            <span className="inline-flex items-center gap-1 rounded-full bg-done px-2 py-0.5 text-xs font-semibold text-ink">
                              <RefreshIcon className="h-3 w-3" />
                              <span>{playCount} {playCount === 1 ? 'play' : 'plays'}</span>
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-ink-soft">{whenLabel(note.created_at, profile.timezone)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-pressed={note.favorited}
                          aria-label={note.favorited ? 'Unsave voice note' : 'Save voice note'}
                          disabled={busy}
                          onClick={() => void toggleFavorite(note)}
                          className="btn-soft !min-h-[40px] !px-3 text-xs"
                        >
                          {note.favorited ? '💗 Saved' : '🤍 Save'}
                        </button>
                        {isMine && confirmDeleteId !== note.id && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(note.id)}
                            className="btn-soft !min-h-[40px] !px-3 text-xs"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

                    {note.caption && (
                      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-ink">
                        <LinkedText text={note.caption} />
                      </p>
                    )}

                    {/* S-27: Single round play/pause + real waveform bars + 1x / 1.5x toggle */}
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={loadingAudioId === note.id}
                        aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
                        onClick={() => void ensureAudioAndTogglePlay(note)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-base font-bold text-on-primary shadow-soft transition-transform active:scale-95"
                      >
                        {loadingAudioId === note.id ? (
                          <span aria-hidden="true">…</span>
                        ) : isPlaying ? (
                          <PauseIcon className="h-5 w-5" />
                        ) : (
                          <PlayIcon className="h-5 w-5 translate-x-[1px]" />
                        )}
                      </button>

                      <div className="flex h-8 flex-1 items-center gap-1 px-1" aria-hidden="true">
                        {bars.map((h, i) => {
                          const played = (i + 1) / bars.length <= progress
                          return (
                            <span
                              key={i}
                              className={`waveform-bar flex-1 rounded-full transition-opacity ${
                                played ? 'opacity-100' : 'opacity-45'
                              }`}
                              style={{ height: `${Math.round(h * 100)}%` }}
                            />
                          )
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => cycleSpeed(note.id)}
                        className="btn-soft !min-h-[36px] !px-2.5 text-xs font-semibold"
                        aria-label={`Playback speed ${rate}x`}
                      >
                        {rate}x
                      </button>
                    </div>

                    {audioUrl && (
                      <audio
                        ref={(el) => {
                          audioRefs.current[note.id] = el
                        }}
                        src={audioUrl}
                        preload="metadata"
                        onPlay={() => void handlePlay(note)}
                        onError={() => handleAudioError(note)}
                        onPause={() => setPlayingId((curr) => (curr === note.id ? null : curr))}
                        onEnded={() => {
                          setPlayingId((curr) => (curr === note.id ? null : curr))
                          setProgressById((prev) => ({ ...prev, [note.id]: 1 }))
                        }}
                        onTimeUpdate={(e) => {
                          const el = e.currentTarget
                          if (el.duration > 0 && Number.isFinite(el.duration)) {
                            setProgressById((prev) => ({ ...prev, [note.id]: el.currentTime / el.duration }))
                          }
                        }}
                        className="hidden"
                      />
                    )}

                    <ReactionBar
                      targetTable="voice_notes"
                      targetId={note.id}
                      reactions={reactionsMap.get(note.id) ?? []}
                      onChange={handleReactionChange}
                    />

                    {isMine && confirmDeleteId === note.id && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="text-xs text-ink-soft">Delete this voice note?</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void deleteVoiceNote(note)}
                          className="btn-primary !min-h-[40px] !px-4 text-xs"
                        >
                          Yes, delete
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="btn-soft !min-h-[40px] !px-4 text-xs"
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
              <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="btn-soft self-center text-sm">
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  )
}
