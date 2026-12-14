import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { LoadError } from '../../components/LoadError'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { ImageError, prepareSelfie } from '../../lib/image'
import { fetchImageFile, saveFileToPhone, selfieFilename } from '../../lib/saveToPhone'
import { expiryInfo } from '../../lib/selfieExpiry'
import { POSE_PROMPTS, REACTION_STICKERS, poseForDay, type SelfieRow, type SelfieStatus } from '../../lib/showUp'
import { supabase } from '../../lib/supabase'
import { todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

function mimeFromPath(path: string | null): string {
  if (!path) return 'image/jpeg'
  if (/\.png$/i.test(path)) return 'image/png'
  if (/\.webp$/i.test(path)) return 'image/webp'
  return 'image/jpeg'
}

function extFromMime(mime: string): string {
  if (mime.includes('png')) return 'png'
  if (mime.includes('webp')) return 'webp'
  return 'jpg'
}

function statusMeta(status: SelfieStatus): { emoji: string; label: string; tone: string } {
  if (status === 'confirmed') return { emoji: '✓', label: 'Confirmed', tone: 'bg-done text-ink' }
  if (status === 'retry') return { emoji: '↻', label: 'Try again', tone: 'selfie-urgent text-ink' }
  return { emoji: '☁️', label: 'Pending review', tone: 'bg-card2 text-ink-soft' }
}

export function TodaysBoothTab() {
  const { profile, other } = useAuth()
  const { data: corner, refresh: refreshCorner } = useCornerData()
  const { show: showToast } = useToast()

  const day = corner?.day ?? (profile ? todayIn(profile.timezone) : todayIn('UTC'))
  const otherName = other?.display_name ?? 'your favourite person'
  const petName = corner?.pet?.name ?? 'Biscuit'
  const promptText = poseForDay(day) || POSE_PROMPTS[0]

  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const prefetchedFileRef = useRef<{ path: string; file: File } | null>(null)
  const commentInputId = useId()

  const [busy, setBusy] = useState(false)
  const [savingPhoto, setSavingPhoto] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [reaction, setReaction] = useState<string>('')
  const [comment, setComment] = useState('')

  const fetcher = useCallback(async () => {
    const { data, error } = await supabase.from('selfies').select('*').eq('day', day)
    if (error) throw error
    return (data ?? []) as SelfieRow[]
  }, [day])

  const { data: rows, loading, failed, reload } = useLoad(fetcher, `selfies:${day}:${profile?.id ?? ''}`, 20_000)

  const mySelfie = rows?.find((r) => r.author_id === profile?.id) ?? null
  const theirSelfie = other ? rows?.find((r) => r.author_id === other.id) ?? null : null

  const theirExpiry = theirSelfie ? expiryInfo(theirSelfie.image_expires_at) : null
  const theirHasLivePhoto = Boolean(theirSelfie?.storage_path && theirExpiry && !theirExpiry.expired)
  const theirDownloadName = theirSelfie
    ? selfieFilename(day, otherName, mimeFromPath(theirSelfie.storage_path))
    : `our-corner-${day}.jpg`

  // Pre-fetch the other person's revealed selfie so iOS Save works right inside the tap gesture.
  useEffect(() => {
    prefetchedFileRef.current = null
    const path = theirSelfie?.storage_path
    if (!path || !theirHasLivePhoto) return
    let alive = true
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from('selfies').createSignedUrl(path, 3600)
        if (!alive || error || !data?.signedUrl) return
        const file = await fetchImageFile(data.signedUrl, theirDownloadName)
        if (alive) prefetchedFileRef.current = { path, file }
      } catch {
        // Fallback will fetch on tap if prefetch couldn't complete.
      }
    })()
    return () => {
      alive = false
    }
  }, [theirDownloadName, theirHasLivePhoto, theirSelfie?.storage_path])

  if (!profile) return null

  async function handleFilePick(e: ChangeEvent<HTMLInputElement>) {
    const raw = e.target.files?.[0]
    e.target.value = ''
    if (!raw || !profile) return

    setUploadError(null)
    setBusy(true)
    let uploadedPath: string | null = null
    try {
      const prepared = await prepareSelfie(raw)
      const ext = extFromMime(prepared.type)
      const path = `${profile.id}/${day}/${crypto.randomUUID()}.${ext}`

      const { error: upErr } = await supabase.storage.from('selfies').upload(path, prepared, {
        contentType: prepared.type,
      })
      if (upErr) throw upErr
      uploadedPath = path

      const poseToSave = profile.skip_pose_prompt ? null : promptText
      if (mySelfie && (mySelfie.status === 'pending' || mySelfie.status === 'retry')) {
        const { error: updErr } = await supabase
          .from('selfies')
          .update({ storage_path: path, status: 'pending', pose_prompt: poseToSave })
          .eq('id', mySelfie.id)
        if (updErr) throw updErr
      } else {
        const { error: insErr } = await supabase.from('selfies').insert({
          author_id: profile.id,
          day,
          storage_path: path,
          pose_prompt: poseToSave,
        })
        if (insErr) throw insErr
      }

      await Promise.all([reload(), refreshCorner()])
      showToast({ message: 'Selfie posted 📸' })
    } catch (err) {
      if (uploadedPath) {
        await supabase.storage.from('selfies').remove([uploadedPath]).catch(() => undefined)
      }
      if (err instanceof ImageError) {
        setUploadError(err.message)
      } else {
        setUploadError(SAVE_PROBLEM)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveOtherSelfie() {
    if (!theirSelfie?.storage_path || savingPhoto) return
    setSavingPhoto(true)
    try {
      let file =
        prefetchedFileRef.current?.path === theirSelfie.storage_path ? prefetchedFileRef.current.file : null
      if (!file) {
        const { data, error } = await supabase.storage
          .from('selfies')
          .createSignedUrl(theirSelfie.storage_path, 3600)
        if (error || !data?.signedUrl) throw new Error('no-url')
        file = await fetchImageFile(data.signedUrl, theirDownloadName)
        prefetchedFileRef.current = { path: theirSelfie.storage_path, file }
      }
      const res = await saveFileToPhone(file)
      if (res === 'downloaded') showToast({ message: 'Saved to your device 📸' })
      else if (res === 'shared') showToast({ message: 'Ready to save from share sheet 📸' })
    } catch {
      showToast({ message: "Couldn't save that photo right now." })
    } finally {
      setSavingPhoto(false)
    }
  }

  async function handleReview(nextStatus: 'confirmed' | 'retry') {
    if (!theirSelfie || busy) return
    setReviewError(null)
    setBusy(true)
    try {
      const { error } = await supabase
        .from('selfies')
        .update({
          status: nextStatus,
          reaction: reaction || null,
          comment: comment.trim() || null,
        })
        .eq('id', theirSelfie.id)
      if (error) throw error

      setReaction('')
      setComment('')
      await Promise.all([reload(), refreshCorner()])
      if (nextStatus === 'confirmed') {
        if (mySelfie?.status === 'confirmed') {
          showToast({ message: `Both confirmed — ${petName} got fed! 🍓` })
        } else {
          showToast({ message: 'Confirmed! ✨' })
        }
      } else {
        showToast({ message: `Asked ${otherName} for a fresh selfie ↻` })
      }
    } catch {
      setReviewError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  if (failed && !rows) {
    return <LoadError onRetry={() => void reload()} />
  }

  const myExpiry = mySelfie ? expiryInfo(mySelfie.image_expires_at) : null
  const myHasLivePhoto = Boolean(mySelfie?.storage_path && myExpiry && !myExpiry.expired)
  const myBadge = mySelfie ? statusMeta(mySelfie.status) : null
  const theirBadge = theirSelfie ? statusMeta(theirSelfie.status) : null
  const canRetake = Boolean(mySelfie && (mySelfie.status === 'pending' || mySelfie.status === 'retry'))

  return (
    <div className="flex flex-col gap-4">
      {failed && rows && <LoadError compact onRetry={() => void reload()} />}

      {!profile.skip_pose_prompt && (
        <section aria-label="Today's pose prompt" className="card flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Pose of the day</p>
            <p className="mt-0.5 font-heading text-lg font-semibold text-ink [overflow-wrap:anywhere]">{promptText}</p>
          </div>
          <Link to="/settings/profile" className="inline-flex min-h-[44px] items-center text-sm text-ink-soft underline">
            Hide prompt
          </Link>
        </section>
      )}

      {/* Hidden file inputs triggered by accessible buttons below */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="user"
        aria-label="Take a selfie with camera"
        className="sr-only"
        onChange={(e) => void handleFilePick(e)}
        disabled={busy}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        aria-label="Choose a selfie photo"
        className="sr-only"
        onChange={(e) => void handleFilePick(e)}
        disabled={busy}
      />

      {loading && !rows ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card h-64 animate-pulse bg-card2" />
          <div className="card h-64 animate-pulse bg-card2" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {/* My selfie card */}
          <section aria-label="Your selfie today" className="card flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Your selfie</h2>
              {myBadge && (
                <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${myBadge.tone}`}>
                  <span aria-hidden="true">{myBadge.emoji}</span>
                  {myBadge.label}
                </span>
              )}
            </div>

            {!mySelfie ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl bg-bg p-5 text-center">
                <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
                  Share a quick hello for today. Original quality is kept — photos gently float away after 24 hours.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy}
                    onClick={() => cameraInputRef.current?.click()}
                  >
                    {busy ? 'Uploading…' : 'Take selfie 📸'}
                  </button>
                  <button
                    type="button"
                    className="btn-soft"
                    disabled={busy}
                    onClick={() => galleryInputRef.current?.click()}
                  >
                    Choose photo
                  </button>
                </div>
              </div>
            ) : (
              <>
                {myHasLivePhoto && mySelfie.storage_path ? (
                  <SignedImage
                    bucket="selfies"
                    path={mySelfie.storage_path}
                    alt="Your selfie today"
                    fit="contain"
                    expandable
                    downloadName={selfieFilename(day, profile.display_name, mimeFromPath(mySelfie.storage_path))}
                  />
                ) : (
                  <div className="flex flex-col items-center rounded-2xl bg-bg p-6 text-center">
                    <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
                      This photo has floated away ☁️
                    </p>
                  </div>
                )}

                {myExpiry && myHasLivePhoto && (
                  <p
                    className={`self-start rounded-full px-3 py-1 text-xs font-semibold ${
                      myExpiry.urgent ? 'selfie-urgent text-ink' : 'bg-card2 text-ink-soft'
                    }`}
                  >
                    ⏳ {myExpiry.label}
                  </p>
                )}

                {(mySelfie.reaction || mySelfie.comment) && (
                  <div role="status" className="rounded-2xl bg-bg px-4 py-3 text-sm">
                    <p className="font-semibold text-ink">
                      From {otherName} {mySelfie.reaction ?? ''}
                    </p>
                    {mySelfie.comment && (
                      <p className="mt-1 text-ink-soft [overflow-wrap:anywhere]">{mySelfie.comment}</p>
                    )}
                  </div>
                )}

                {mySelfie.status === 'retry' && (
                  <p role="status" className="text-sm text-ink-soft">
                    {otherName} asked for a fresh one — upload a new photo whenever you&apos;re ready.
                  </p>
                )}

                {canRetake && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={busy}
                      onClick={() => galleryInputRef.current?.click()}
                    >
                      {busy ? 'Uploading…' : 'Retake photo ↻'}
                    </button>
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={busy}
                      onClick={() => cameraInputRef.current?.click()}
                    >
                      Camera 📸
                    </button>
                  </div>
                )}
              </>
            )}

            {uploadError && (
              <p role="alert" className="rounded-2xl bg-card2 px-4 py-2 text-sm font-semibold text-ink">
                {uploadError}
              </p>
            )}
          </section>

          {/* Other person's selfie card */}
          <section aria-label={`${otherName}'s selfie today`} className="card flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{otherName}&apos;s selfie</h2>
              {mySelfie && theirBadge && (
                <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${theirBadge.tone}`}>
                  <span aria-hidden="true">{theirBadge.emoji}</span>
                  {theirBadge.label}
                </span>
              )}
            </div>

            {!other ? (
              <div className="flex flex-col items-center rounded-2xl bg-bg p-6 text-center">
                <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
                  Once the other person signs in, their daily selfies will appear right here ☁️
                </p>
              </div>
            ) : !mySelfie ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl bg-bg p-6 text-center">
                <span className="text-3xl" aria-hidden="true">🔒</span>
                <p className="w-full min-w-0 font-heading text-base font-semibold text-ink [overflow-wrap:anywhere]">
                  Post your selfie first to reveal {otherName}&apos;s hello 📸
                </p>
                <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
                  Both photos unlock together so it&apos;s always a two-way surprise.
                </p>
              </div>
            ) : !theirSelfie ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl bg-bg p-6 text-center">
                <span className="text-3xl" aria-hidden="true">☁️</span>
                <p className="w-full min-w-0 font-heading text-base font-semibold text-ink [overflow-wrap:anywhere]">
                  Waiting for {otherName} to show up today ☁️
                </p>
              </div>
            ) : (
              <>
                {theirHasLivePhoto && theirSelfie.storage_path ? (
                  <SignedImage
                    bucket="selfies"
                    path={theirSelfie.storage_path}
                    alt={`${otherName}'s selfie today`}
                    fit="contain"
                    expandable
                    downloadName={theirDownloadName}
                  />
                ) : (
                  <div className="flex flex-col items-center rounded-2xl bg-bg p-6 text-center">
                    <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
                      This photo has floated away ☁️
                    </p>
                  </div>
                )}

                {theirExpiry && theirHasLivePhoto && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        theirExpiry.urgent ? 'selfie-urgent text-ink' : 'bg-card2 text-ink-soft'
                      }`}
                    >
                      ⏳ {theirExpiry.label}
                    </span>
                    <button
                      type="button"
                      className="btn-soft !px-4 text-sm"
                      disabled={savingPhoto}
                      onClick={() => void handleSaveOtherSelfie()}
                    >
                      {savingPhoto ? 'Saving…' : 'Save to device 💾'}
                    </button>
                  </div>
                )}

                {theirSelfie.status === 'pending' && (
                  <div className="flex flex-col gap-3 rounded-2xl bg-bg p-4">
                    <p className="text-sm font-semibold text-ink">Leave a reaction &amp; confirm</p>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Reaction stickers">
                      {REACTION_STICKERS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          aria-pressed={reaction === emoji}
                          aria-label={`React with ${emoji}`}
                          onClick={() => setReaction((cur) => (cur === emoji ? '' : emoji))}
                          className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-xl transition-transform active:scale-95 ${
                            reaction === emoji ? 'bg-primary text-on-primary shadow-soft' : 'bg-card2 text-ink'
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>

                    <label htmlFor={commentInputId} className="flex flex-col gap-1 text-sm font-semibold text-ink">
                      Little note (optional)
                      <input
                        id={commentInputId}
                        type="text"
                        className="field"
                        maxLength={140}
                        placeholder="Looking cozy!"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                      />
                    </label>

                    {reviewError && (
                      <p role="alert" className="text-sm font-semibold text-ink">
                        {reviewError}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busy || !theirHasLivePhoto}
                        onClick={() => void handleReview('confirmed')}
                      >
                        ✔ Confirm
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        disabled={busy}
                        onClick={() => void handleReview('retry')}
                      >
                        ↻ Try again
                      </button>
                    </div>
                  </div>
                )}

                {theirSelfie.status === 'confirmed' && (
                  <div role="status" className="rounded-2xl bg-bg px-4 py-3 text-sm">
                    <p className="font-semibold text-ink">
                      Confirmed ✓ {theirSelfie.reaction ?? ''}
                    </p>
                    {theirSelfie.comment && (
                      <p className="mt-1 text-ink-soft [overflow-wrap:anywhere]">{theirSelfie.comment}</p>
                    )}
                  </div>
                )}

                {theirSelfie.status === 'retry' && (
                  <p role="status" className="text-sm text-ink-soft">
                    Asked {otherName} for a fresh selfie ↻
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
