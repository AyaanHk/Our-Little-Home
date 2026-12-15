import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { LoadError } from '../../components/LoadError'
import { Pup } from '../../components/Pup'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { ImageError, prepareSelfie } from '../../lib/image'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { fetchImageFile, isAppleMobile, saveFileToPhone, selfieFilename } from '../../lib/saveToPhone'
import { expiryInfo } from '../../lib/selfieExpiry'
import { POSE_PROMPTS, REACTION_STICKERS, poseForDay, type SelfieStatus } from '../../lib/showUp'
import { supabase } from '../../lib/supabase'
import { todayIn } from '../../lib/time'
import { softHaptic } from '../../lib/world'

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
  if (status === 'retry') return { emoji: '↻', label: 'One more, please 🥺', tone: 'selfie-urgent text-ink' }
  return { emoji: '☁️', label: 'Waiting for a little thumbs-up ☁️', tone: 'bg-card2 text-ink-soft' }
}

const BURST_HEARTS = [
  { emoji: '💗', left: '22%', hx: '-22px', delay: '0s' },
  { emoji: '✨', left: '38%', hx: '-10px', delay: '0.1s' },
  { emoji: '💛', left: '50%', hx: '0px', delay: '0.05s' },
  { emoji: '💗', left: '64%', hx: '12px', delay: '0.15s' },
  { emoji: '✨', left: '78%', hx: '24px', delay: '0.2s' },
]

export function TodaysBoothTab() {
  const { profile, other } = useAuth()
  const { data: corner, loading, failed, refresh: refreshCorner } = useCornerData()
  const { show: showToast } = useToast()

  const day = corner?.day ?? (profile ? todayIn(profile.timezone) : todayIn('UTC'))
  const myName = preferredName(profile)
  const otherName = preferredName(other, 'your favourite person')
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
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [celebrateKey, setCelebrateKey] = useState(0)

  // Keep 24h expiry labels accurate while the tab is open without extra network requests.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNowMs(Date.now())
    }, 30_000)
    return () => window.clearInterval(id)
  }, [])

  const rows = corner?.todaySelfies ?? null
  const mySelfie = rows?.find((r) => r.author_id === profile?.id) ?? null
  const theirSelfie = other ? rows?.find((r) => r.author_id === other.id) ?? null : null
  const nowDate = new Date(nowMs)

  const theirExpiry = theirSelfie ? expiryInfo(theirSelfie.image_expires_at, nowDate) : null
  const theirHasLivePhoto = Boolean(theirSelfie?.storage_path && theirExpiry && !theirExpiry.expired)
  const theirDownloadName = theirSelfie
    ? selfieFilename(day, otherName, mimeFromPath(theirSelfie.storage_path))
    : `our-corner-${day}.jpg`

  // Pre-fetch the other person's revealed selfie ONLY on iOS/iPadOS so Share Sheet works inside the tap gesture.
  useEffect(() => {
    prefetchedFileRef.current = null
    if (!isAppleMobile()) return
    const path = theirSelfie?.storage_path
    const expiresAt = theirSelfie?.image_expires_at
    if (!path || !expiresAt || !theirHasLivePhoto) return
    const remainingSec = Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)
    if (remainingSec <= 0) return

    let alive = true
    void (async () => {
      try {
        const ttl = Math.min(3600, Math.max(1, remainingSec))
        const { data, error } = await supabase.storage.from('selfies').createSignedUrl(path, ttl)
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
  }, [theirDownloadName, theirHasLivePhoto, theirSelfie?.image_expires_at, theirSelfie?.storage_path])

  if (!profile) return null

  async function handleFilePick(e: ChangeEvent<HTMLInputElement>) {
    const raw = e.target.files?.[0]
    e.target.value = ''
    if (!raw || !profile) return

    setUploadError(null)
    setBusy(true)
    let uploadedPath: string | null = null
    const previousPath = mySelfie?.storage_path ?? null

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

        // Remove the replaced selfie object so retakes never leave orphaned files behind.
        if (previousPath && previousPath !== path) {
          await supabase.storage.from('selfies').remove([previousPath]).catch(() => undefined)
        }
      } else {
        const { error: insErr } = await supabase.from('selfies').insert({
          author_id: profile.id,
          day,
          storage_path: path,
          pose_prompt: poseToSave,
        })
        if (insErr) throw insErr
      }

      await refreshCorner()
      showToast({ message: 'Selfie posted 📸' })
      const myName = preferredName(profile, 'Someone')
      const streak = corner?.streakSummary?.current ?? 0
      void sendPushNotice({
        type: 'selfies',
        title: `${myName} posted today's selfie 📸`,
        body:
          streak > 0 && !theirSelfie
            ? `Post yours to keep your ${streak}-day streak glowing 🌱`
            : 'Open Show Up to post yours and reveal!',
        url: PATHS.selfie,
      })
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
    const remainingSec = Math.floor((Date.parse(theirSelfie.image_expires_at) - Date.now()) / 1000)
    if (remainingSec <= 0) {
      showToast({ message: 'This photo has floated away ☁️' })
      return
    }
    setSavingPhoto(true)
    try {
      let file =
        prefetchedFileRef.current?.path === theirSelfie.storage_path ? prefetchedFileRef.current.file : null
      if (!file) {
        const ttl = Math.min(3600, Math.max(1, remainingSec))
        const { data, error } = await supabase.storage
          .from('selfies')
          .createSignedUrl(theirSelfie.storage_path, ttl)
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

      if (nextStatus === 'confirmed') softHaptic()
      setReaction('')
      setComment('')
      await refreshCorner()
      const myName = preferredName(profile, 'Someone')
      if (nextStatus === 'confirmed') {
        if (mySelfie?.status === 'confirmed') {
          setCelebrateKey((k) => k + 1)
          showToast({ message: `Both confirmed — ${petName} got fed! 🍓` })
          void sendPushNotice({
            type: 'selfies',
            title: `Both selfies confirmed — ${petName} got fed! 🍓`,
            body: `${myName} confirmed your selfie ✨`,
            url: PATHS.selfie,
          })
        } else {
          showToast({ message: 'Confirmed! ✨' })
          void sendPushNotice({
            type: 'selfies',
            title: `${myName} confirmed your selfie ✨`,
            body: 'Open Show Up to see their reaction.',
            url: PATHS.selfie,
          })
        }
      } else {
        showToast({ message: `Asked ${otherName} for a fresh selfie ↻` })
        void sendPushNotice({
          type: 'selfies',
          title: `${myName} asked for a fresh selfie ↻`,
          body: "Open Today's Booth to take another one.",
          url: PATHS.selfie,
        })
      }
    } catch {
      setReviewError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  if (failed && !rows) {
    return <LoadError onRetry={() => void refreshCorner()} />
  }

  const myExpiry = mySelfie ? expiryInfo(mySelfie.image_expires_at, nowDate) : null
  const myHasLivePhoto = Boolean(mySelfie?.storage_path && myExpiry && !myExpiry.expired)
  const myBadge = mySelfie ? statusMeta(mySelfie.status) : null
  const theirBadge = theirSelfie ? statusMeta(theirSelfie.status) : null
  const canRetake = Boolean(mySelfie && (mySelfie.status === 'pending' || mySelfie.status === 'retry'))
  const bothRevealed = Boolean(mySelfie && theirSelfie)
  const bothConfirmed = mySelfie?.status === 'confirmed' && theirSelfie?.status === 'confirmed'

  return (
    <div className="flex flex-col gap-4">
      {failed && rows && <LoadError compact onRetry={() => void refreshCorner()} />}

      {bothConfirmed && (
        <section
          key={celebrateKey}
          aria-label="Both showed up celebration"
          className="card relative flex flex-col items-center gap-2 overflow-hidden text-center"
        >
          <div className="relative flex items-center justify-center pt-1">
            <div className="pup-happy-spin">
              <Pup size={88} accessories={corner?.pet?.accessories ?? []} />
            </div>
            {BURST_HEARTS.map((h, i) => (
              <span
                key={i}
                aria-hidden="true"
                className="heart-burst-item top-3 text-lg"
                style={{ left: h.left, animationDelay: h.delay, ['--hx' as string]: h.hx }}
              >
                {h.emoji}
              </span>
            ))}
          </div>
          <p className="font-heading text-base font-semibold text-ink">
            You both showed up today — {petName} is spinning with joy! 💗
          </p>
        </section>
      )}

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
                <div className={`polaroid-card polaroid-left ${bothRevealed ? 'polaroid-reveal' : ''}`}>
                  {myHasLivePhoto && mySelfie.storage_path ? (
                    <SignedImage
                      bucket="selfies"
                      path={mySelfie.storage_path}
                      alt="Your selfie today"
                      fit="contain"
                      expandable
                      expiresAt={mySelfie.image_expires_at}
                      downloadName={selfieFilename(day, myName, mimeFromPath(mySelfie.storage_path))}
                    />
                  ) : (
                    <div className="flex flex-col items-center rounded-2xl bg-bg p-6 text-center">
                      <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
                        This photo has floated away ☁️
                      </p>
                    </div>
                  )}
                  {(mySelfie.pose_prompt || mySelfie.reaction || mySelfie.comment) && (
                    <div className="mt-2 px-1 text-center">
                      {mySelfie.pose_prompt && (
                        <p className="font-hand text-lg leading-snug text-ink-soft [overflow-wrap:anywhere]">
                          {mySelfie.pose_prompt}
                        </p>
                      )}
                      {(mySelfie.reaction || mySelfie.comment) && (
                        <p role="status" className="mt-1 font-hand text-xl text-ink [overflow-wrap:anywhere]">
                          {mySelfie.reaction ? `${mySelfie.reaction} ` : ''}
                          {mySelfie.comment ? `“${mySelfie.comment}” — ${otherName}` : `From ${otherName}`}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {myExpiry && myHasLivePhoto && (
                  <p
                    className={`self-start rounded-full px-3 py-1 text-xs font-semibold ${
                      myExpiry.urgent ? 'selfie-urgent text-ink' : 'bg-card2 text-ink-soft'
                    }`}
                  >
                    ⏳ {myExpiry.label}
                  </p>
                )}

                {mySelfie.status === 'retry' && (
                  <p role="status" className="text-sm text-ink-soft">
                    {otherName} asked for a fresh one — upload a new photo whenever you&apos;re ready.
                  </p>
                )}

                {canRetake && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={busy}
                      onClick={() => galleryInputRef.current?.click()}
                    >
                      {busy ? 'Uploading…' : 'Retake photo ↻'}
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
                <div className="polaroid-card polaroid-right polaroid-reveal">
                  {theirHasLivePhoto && theirSelfie.storage_path ? (
                    <SignedImage
                      bucket="selfies"
                      path={theirSelfie.storage_path}
                      alt={`${otherName}'s selfie today`}
                      fit="contain"
                      expandable
                      expiresAt={theirSelfie.image_expires_at}
                      downloadName={theirDownloadName}
                    />
                  ) : (
                    <div className="flex flex-col items-center rounded-2xl bg-bg p-6 text-center">
                      <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
                        This photo has floated away ☁️
                      </p>
                    </div>
                  )}
                  {(theirSelfie.pose_prompt || theirSelfie.reaction || theirSelfie.comment) && (
                    <div className="mt-2 px-1 text-center">
                      {theirSelfie.pose_prompt && (
                        <p className="font-hand text-lg leading-snug text-ink-soft [overflow-wrap:anywhere]">
                          {theirSelfie.pose_prompt}
                        </p>
                      )}
                      {theirSelfie.status === 'confirmed' && (theirSelfie.reaction || theirSelfie.comment) && (
                        <p role="status" className="mt-1 font-hand text-xl text-ink [overflow-wrap:anywhere]">
                          {theirSelfie.reaction ? `${theirSelfie.reaction} ` : ''}
                          {theirSelfie.comment ? `“${theirSelfie.comment}”` : 'Confirmed ✓'}
                        </p>
                      )}
                    </div>
                  )}
                </div>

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
                        Yes, that&apos;s you 💗
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        disabled={busy}
                        onClick={() => void handleReview('retry')}
                      >
                        ↻ One more, please 🥺
                      </button>
                    </div>
                  </div>
                )}

                {theirSelfie.status === 'confirmed' && !theirSelfie.reaction && !theirSelfie.comment && (
                  <div role="status" className="rounded-2xl bg-bg px-4 py-3 text-sm">
                    <p className="font-semibold text-ink">Confirmed ✓</p>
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
