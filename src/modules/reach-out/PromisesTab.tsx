import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CloseIcon, PhotoUploadIcon } from '../../components/CuteIcons'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { DraftRestoredBanner } from '../../components/DraftRestoredBanner'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { LoveBurst } from '../../components/LoveBurst'
import { Sheet } from '../../components/Sheet'
import { CP07_PROMISE_CHIPS } from '../../lib/contentPack'
import { markModuleSeen } from '../../lib/cornerData'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { ImageError, compressImage, imageExtensionFor } from '../../lib/image'
import { preferredName } from '../../lib/names'
import { formatPushTitle, sendPushNotice, sendPushTakenBack } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  PROMISE_PRESETS,
  biscuitEmptyCopy,
  endOfLocalDayToIso,
  isPromiseExpired,
  type PromiseRow,
} from '../../lib/reachOut'
import { playSoftSound } from '../../lib/sound'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { daysUntil, formatShortDate, todayIn, whenLabel } from '../../lib/time'
import { useDraft } from '../../lib/useDraft'
import { useLoad } from '../../lib/useLoad'
import { usePetName } from '../../lib/usePetName'
import { softHaptic } from '../../lib/world'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 30
const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000
const PROMISE_COLUMNS =
  'id, created_at, from_id, to_id, title, description, expires_at, redeemed_at, fulfilled_at, reminded_at, is_request, fulfilled_timeline_id'

function canEditPromise(p: PromiseRow, meId: string): boolean {
  if (p.from_id !== meId || p.redeemed_at || p.is_request) return false
  return Date.now() <= Date.parse(p.created_at) + EDIT_WINDOW_MS
}

export function PromisesTab() {
  const { profile, other } = useAuth()
  const { data: corner, refresh } = useCornerData()
  const { show } = useToast()
  const petName = usePetName()

  const [mode, setMode] = useState<'give' | 'request'>('give')
  const [title, setTitle, clearTitleDraft] = useDraft('promise-title', '')
  const [description, setDescription, clearDescDraft, descRestoredAt] = useDraft('promise-desc', '')
  const [expiryDate, setExpiryDate] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmRedeemId, setConfirmRedeemId] = useState<string | null>(null)
  const [editing, setEditing] = useState<PromiseRow | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDesc, setEditDesc] = useState('')
  const [fulfilling, setFulfilling] = useState<PromiseRow | null>(null)
  const [fulfillPhoto, setFulfillPhoto] = useState<File | null>(null)
  const [burstActive, setBurstActive] = useState(false)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [olderRows, setOlderRows] = useState<PromiseRow[]>([])
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const meId = profile?.id ?? ''

  useEffect(() => {
    if (!meId) return
    void markModuleSeen(meId, 'promises').then(() => refresh())
  }, [meId, refresh])

  const loaded = useLoad<{ rows: PromiseRow[]; hasMore: boolean }>(
    async () => {
      if (!meId) return { rows: [], hasMore: false }
      const { data, error } = await supabase
        .from('promises')
        .select(PROMISE_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE + 1)
      if (error) throw error
      const list = (data ?? []) as PromiseRow[]
      return {
        rows: list.slice(0, PAGE_SIZE),
        hasMore: list.length > PAGE_SIZE,
      }
    },
    `promises|${meId}`,
  )

  useRealtimeTables(['promises'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'your love')
  const myName = preferredName(profile, 'You')
  const latestRows = loaded.data?.rows ?? []
  const seenIds = new Set(latestRows.map((r) => r.id))
  const all = [...latestRows, ...olderRows.filter((r) => !seenIds.has(r.id))]
  const hasMore = hasMoreOlder ?? Boolean(loaded.data?.hasMore)

  const incomingRequests = all.filter((p) => p.is_request && p.to_id === profile.id && !p.fulfilled_at)
  const myRequests = all.filter((p) => p.is_request && p.from_id === profile.id && !p.fulfilled_at)
  const forMe = all.filter((p) => !p.is_request && p.to_id === profile.id)
  const fromMe = all.filter((p) => !p.is_request && p.from_id === profile.id)
  const minDate = todayIn(profile.timezone)

  const expiringSoon =
    forMe
      .filter((p) => {
        if (p.redeemed_at || !p.expires_at || isPromiseExpired(p)) return false
        const d = daysUntil(p.expires_at, profile.timezone)
        return d >= 0 && d <= 7
      })
      .sort((a, b) => Date.parse(a.expires_at!) - Date.parse(b.expires_at!))[0] ?? null

  const quickChips = [...PROMISE_PRESETS, ...CP07_PROMISE_CHIPS.slice(0, 6)]

  async function submitForm(e: FormEvent) {
    e.preventDefault()
    if (!other || busy || !profile) return
    const cleanedTitle = title.trim()
    if (!cleanedTitle) {
      setFormError(mode === 'request' ? 'Tell your love what you are wishing for.' : 'Give your promise a short title first.')
      return
    }
    let expiresAt: string | null = null
    if (mode === 'give' && expiryDate) {
      const localEndIso = endOfLocalDayToIso(expiryDate, profile.timezone)
      const localEndMs = Date.parse(localEndIso)
      if (!Number.isFinite(localEndMs) || localEndMs <= Date.now()) {
        setFormError('Pick an expiry date in the future, or leave it blank.')
        return
      }
      expiresAt = localEndIso
    }

    setFormError('')
    setBusy(true)
    const { data: createdRow, error } = await supabase
      .from('promises')
      .insert({
        to_id: other.id,
        title: cleanedTitle,
        description: description.trim() || null,
        expires_at: expiresAt,
        is_request: mode === 'request',
      })
      .select('id')
      .single()
    const createdId = (createdRow as { id?: string } | null)?.id
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('send')
    clearTitleDraft()
    clearDescDraft()
    setExpiryDate('')
    show({
      message:
        mode === 'request'
          ? `Sent your little request to ${otherName} 🥹`
          : `Promise tucked into ${otherName}'s shelf 🎟️`,
    })
    void sendPushNotice({
      type: 'promises',
      tag: createdId ? `promise-${createdId}` : undefined,
      title: formatPushTitle('promise', myName),
      body: mode === 'request' ? `${myName} asked for a sweet little promise.` : 'Open Little Promises to see your new ticket.',
      url: PATHS.promises,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function acceptRequest(req: PromiseRow) {
    if (busy || !other) return
    setBusy(true)
    const { error: insErr } = await supabase.from('promises').insert({
      to_id: req.from_id,
      title: req.title,
      description: req.description,
      is_request: false,
    })
    if (insErr) {
      setBusy(false)
      show({ message: SAVE_PROBLEM })
      return
    }
    await supabase
      .from('promises')
      .update({ redeemed_at: new Date().toISOString(), fulfilled_at: new Date().toISOString() })
      .eq('id', req.id)
    setBusy(false)
    softHaptic()
    setBurstActive(true)
    show({ message: `You promised "${req.title}" to ${otherName} 💗` })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editing || busy) return
    const cleaned = editTitle.trim()
    if (!cleaned) return
    setBusy(true)
    const { error } = await supabase
      .from('promises')
      .update({ title: cleaned, description: editDesc.trim() || null })
      .eq('id', editing.id)
    setBusy(false)
    if (error) {
      show({ message: error.message || SAVE_PROBLEM })
      return
    }
    setEditing(null)
    show({ message: 'Promise updated 💗' })
    await loaded.reload()
  }

  async function redeemPromise(p: PromiseRow) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase
      .from('promises')
      .update({ redeemed_at: new Date().toISOString() })
      .eq('id', p.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('pop')
    show({ message: `Asked for "${p.title}"! Mark it kept once it happens ✨` })
    void sendPushNotice({
      type: 'promises',
      title: formatPushTitle('promise-redeemed', myName),
      body: p.title,
      url: PATHS.promises,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function markPromiseKept(e: FormEvent) {
    e.preventDefault()
    if (!fulfilling || busy || !profile) return
    setBusy(true)
    let timelineId: string | null = null

    try {
      if (fulfillPhoto) {
        const compressed = await compressImage(fulfillPhoto)
        const path = `timeline/${profile.id}/${makeUuid()}.${imageExtensionFor(compressed)}`
        const res = await uploadWithRollback<{ id?: string } | null>({
          bucket: 'memories',
          path,
          file: compressed,
          contentType: compressed.type || 'image/webp',
          insertRow: async () =>
            supabase
              .from('timeline_events')
              .insert({
                title: `Promise kept: ${fulfilling.title}`,
                event_date: todayIn(profile.timezone),
                emoji: '💞',
                description: fulfilling.description || `A promise from ${otherName}, kept with love.`,
                photo_path: path,
              })
              .select('id')
              .single(),
        })
        if (!res.error) {
          timelineId = (res.data as { id?: string } | null)?.id ?? null
        }
      }

      const { error } = await supabase
        .from('promises')
        .update({
          fulfilled_at: new Date().toISOString(),
          fulfilled_timeline_id: timelineId,
        })
        .eq('id', fulfilling.id)
      setBusy(false)
      if (error) {
        show({ message: SAVE_PROBLEM })
        return
      }
      softHaptic()
      playSoftSound('pop')
      setBurstActive(true)
      setFulfilling(null)
      setFulfillPhoto(null)
      show({ message: timelineId ? 'Promise kept & tucked into our Timeline 💞' : 'Promise kept 💞' })
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      setBusy(false)
      show({ message: err instanceof ImageError ? err.message : SAVE_PROBLEM })
    }
  }

  async function removePromise(id: string) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.from('promises').delete().eq('id', id)
    setBusy(false)
    setConfirmDeleteId(null)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: 'Promise removed ☁️' })
    void sendPushTakenBack({
      type: 'promises',
      tag: `promise-${id}`,
      body: 'A promise was taken back.',
      url: PATHS.promises,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const last = all[all.length - 1]
    let q = supabase
      .from('promises')
      .select(PROMISE_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE + 1)
    if (last) q = q.lt('created_at', last.created_at)
    const { data, error } = await q
    setLoadingMore(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const batch = (data ?? []) as PromiseRow[]
    setOlderRows((prev) => [...prev, ...batch.slice(0, PAGE_SIZE)])
    setHasMoreOlder(batch.length > PAGE_SIZE)
  }

  return (
    <div className="flex flex-col gap-5">
      <LoveBurst kind="hearts" active={burstActive} onDone={() => setBurstActive(false)} />
      <ReachOutHeader />

      {incomingRequests.length > 0 && (
        <section className="card flex flex-col gap-3 bg-paper-tint">
          <h2 className="text-lg font-semibold">{otherName} asked for a little promise 🥹</h2>
          <ul className="flex flex-col gap-2">
            {incomingRequests.map((req) => (
              <li key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
                <div>
                  <p className="font-semibold text-ink">{req.title}</p>
                  {req.description && <p className="text-xs text-ink-soft">{req.description}</p>}
                </div>
                <button type="button" disabled={busy} onClick={() => void acceptRequest(req)} className="btn-primary text-xs">
                  Yes, I promise! 💗
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {expiringSoon && (
        <section
          aria-label="Promise of the week"
          className="card pop-in flex flex-wrap items-center justify-between gap-3 bg-card2"
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">✨ Promise of the week</p>
            <p className="font-heading text-lg font-semibold text-ink">{expiringSoon.title}</p>
            <p className="text-xs text-ink-soft">
              Expires {formatShortDate(expiringSoon.expires_at!, profile.timezone)} — don&apos;t let this ticket slip away!
            </p>
          </div>
          {confirmRedeemId === expiringSoon.id ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Confirm redeem ${expiringSoon.title}`}>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmRedeemId(null)
                  void redeemPromise(expiringSoon)
                }}
                className="btn-primary !min-h-[44px] !px-4 text-sm"
              >
                Redeem now 🎟️
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirmRedeemId(null)} className="btn-soft !min-h-[44px] !px-4 text-sm">
                Keep
              </button>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => setConfirmRedeemId(expiringSoon.id)} className="btn-primary shrink-0 text-sm">
              Redeem 🎟️
            </button>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start">
        <form onSubmit={submitForm} className="card flex flex-col gap-4">
          <div className="segmented-tray grid grid-cols-2" role="group" aria-label="Promise mode">
            <button
              type="button"
              aria-pressed={mode === 'give'}
              onClick={() => setMode('give')}
              className={`segmented-btn ${mode === 'give' ? 'segmented-btn-active' : ''}`}
            >
              Give a promise
            </button>
            <button
              type="button"
              aria-pressed={mode === 'request'}
              onClick={() => setMode('request')}
              className={`segmented-btn ${mode === 'request' ? 'segmented-btn-active' : ''}`}
            >
              Can I have a…
            </button>
          </div>

          <div>
            <h2 className="text-xl font-semibold">
              {mode === 'give' ? 'Give a little promise' : 'Ask for a little promise'}
            </h2>
            <p className="text-sm text-ink-soft">
              {mode === 'give'
                ? `Create a cozy ticket ${otherName} can cash in anytime.`
                : `Send a sweet wish to ${otherName} — they can turn it into a real ticket!`}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Starter promise ideas">
            {quickChips.slice(0, 8).map((preset) => (
              <button
                key={preset.title}
                type="button"
                disabled={!other || busy}
                onClick={() => {
                  setTitle(preset.title)
                  setDescription(preset.description)
                  setFormError('')
                }}
                className="suggestion-chip"
              >
                🎟️ {preset.title}
              </button>
            ))}
          </div>

          <DraftRestoredBanner
            restoredAt={descRestoredAt}
            onStartFresh={() => {
              clearTitleDraft()
              clearDescDraft()
            }}
          />
          <label className="flex flex-col gap-1 text-sm font-semibold">
            {mode === 'give' ? 'Promise title' : 'What are you wishing for?'}
            <input
              className="field"
              maxLength={80}
              required
              placeholder="e.g. 20 kisses, no questions asked"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={!other || busy}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Little note (optional)
            <textarea
              className="field min-h-[80px] py-3"
              maxLength={280}
              placeholder="Any sweet details…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={!other || busy}
            />
          </label>

          {mode === 'give' && (
            <div className="flex flex-col gap-1">
              <span className="text-sm font-semibold">Expires on (optional)</span>
              <CozyDatePicker
                value={expiryDate}
                minDate={minDate}
                disabled={!other || busy}
                onChange={(next) => {
                  setExpiryDate(next)
                  setFormError('')
                }}
              />
            </div>
          )}

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <button type="submit" disabled={!other || busy} className="btn-primary self-start">
            {mode === 'give' ? 'Give promise 🎟️' : 'Send request 🥹'}
          </button>
        </form>

        <div className="flex flex-col gap-5">
          <section className="card flex flex-col gap-3">
            <h2 className="text-xl font-semibold">For you</h2>
            {loaded.loading && !loaded.data ? (
              <div className="h-24 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
            ) : forMe.length === 0 ? (
              <EmptyState bare title="No coupons waiting yet">
                {biscuitEmptyCopy('promises', Number((corner?.day ?? '0').slice(-2)) || 0, petName)}
              </EmptyState>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {forMe.map((p) => {
                  const expired = isPromiseExpired(p)
                  const isKept = Boolean(p.fulfilled_at)
                  const isAsked = Boolean(p.redeemed_at && !p.fulfilled_at)
                  return (
                    <li
                      key={p.id}
                      className={`promise-ticket flex flex-col justify-between gap-2 rounded-2xl bg-bg p-4 ${
                        p.redeemed_at ? 'promise-ticket-torn' : ''
                      }`}
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-heading text-lg font-semibold text-ink">{p.title}</h3>
                          {isKept ? (
                            <span className="stamp shrink-0 rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                              Promise kept 💞
                            </span>
                          ) : isAsked ? (
                            <span className="shrink-0 rounded-full bg-paper-tint px-3 py-1 text-xs font-semibold text-primary">
                              Asked for it
                            </span>
                          ) : expired ? (
                            <span className="shrink-0 rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
                              Expired
                            </span>
                          ) : null}
                        </div>
                        {p.description && (
                          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-ink-soft">
                            <LinkedText text={p.description} />
                          </p>
                        )}
                        <p className="text-xs text-ink-soft">
                          From {otherName} · {whenLabel(p.created_at, profile.timezone)}
                          {p.expires_at && !p.redeemed_at ? ` · Expires ${formatShortDate(p.expires_at, profile.timezone)}` : ''}
                          {isKept && p.fulfilled_at ? ` · Kept ${formatShortDate(p.fulfilled_at, profile.timezone)}` : ''}
                        </p>
                      </div>

                      <div className="promise-ticket-tear flex flex-wrap items-center gap-2 pt-2">
                        {!p.redeemed_at && !expired &&
                          (confirmRedeemId === p.id ? (
                            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Confirm redeem ${p.title}`}>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setConfirmRedeemId(null)
                                  void redeemPromise(p)
                                }}
                                className="btn-primary !min-h-[40px] !px-4 text-xs"
                              >
                                Redeem now 🎟️
                              </button>
                              <button type="button" disabled={busy} onClick={() => setConfirmRedeemId(null)} className="btn-soft !min-h-[40px] !px-4 text-xs">
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button type="button" disabled={busy} onClick={() => setConfirmRedeemId(p.id)} className="btn-primary text-xs">
                              Redeem 🎟️
                            </button>
                          ))}
                        {isAsked && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setFulfillPhoto(null)
                              setFulfilling(p)
                            }}
                            className="btn-primary text-xs"
                          >
                            Mark kept 💞
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="card flex flex-col gap-3">
            <h2 className="text-xl font-semibold">From you</h2>
            {myRequests.length > 0 && (
              <div className="flex flex-col gap-1.5 pb-1">
                <p className="text-xs font-semibold text-ink-soft">Your pending requests</p>
                {myRequests.map((req) => (
                  <div key={req.id} className="flex items-center justify-between gap-2 rounded-xl bg-paper-tint px-3 py-2 text-xs">
                    <span>{req.title}</span>
                    <button type="button" onClick={() => void removePromise(req.id)} className="underline">
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            )}
            {fromMe.length === 0 ? (
              <p className="text-sm text-ink-soft">Promises you give will be tracked right here.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {fromMe.map((p) => {
                  const expired = isPromiseExpired(p)
                  const isKept = Boolean(p.fulfilled_at)
                  const isAsked = Boolean(p.redeemed_at && !p.fulfilled_at)
                  const editable = canEditPromise(p, meId)
                  return (
                    <li
                      key={p.id}
                      className={`promise-ticket flex flex-col justify-between gap-2 rounded-2xl bg-bg p-4 ${
                        p.redeemed_at ? 'promise-ticket-torn' : ''
                      }`}
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-heading text-lg font-semibold text-ink">{p.title}</h3>
                          {isKept ? (
                            <span className="stamp shrink-0 rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                              Promise kept 💞
                            </span>
                          ) : isAsked ? (
                            <span className="shrink-0 rounded-full bg-paper-tint px-3 py-1 text-xs font-semibold text-primary">
                              Asked for it
                            </span>
                          ) : expired ? (
                            <span className="shrink-0 rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
                              Expired
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
                              Waiting
                            </span>
                          )}
                        </div>
                        {p.description && (
                          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-ink-soft">
                            <LinkedText text={p.description} />
                          </p>
                        )}
                        <p className="text-xs text-ink-soft">
                          For {otherName} · {whenLabel(p.created_at, profile.timezone)}
                          {p.expires_at && !p.redeemed_at ? ` · Expires ${formatShortDate(p.expires_at, profile.timezone)}` : ''}
                        </p>
                      </div>

                      {!p.redeemed_at && (
                        <div className="promise-ticket-tear flex flex-wrap items-center gap-2 pt-2">
                          {editable && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(p)
                                setEditTitle(p.title)
                                setEditDesc(p.description ?? '')
                              }}
                              className="btn-soft !min-h-[38px] !px-3 text-xs"
                            >
                              Edit
                            </button>
                          )}
                          {confirmDeleteId === p.id ? (
                            <>
                              <span className="text-xs text-ink-soft">Remove?</span>
                              <button type="button" disabled={busy} onClick={() => void removePromise(p.id)} className="btn-primary !min-h-[38px] !px-3 text-xs">
                                Yes
                              </button>
                              <button type="button" disabled={busy} onClick={() => setConfirmDeleteId(null)} className="btn-soft !min-h-[38px] !px-3 text-xs">
                                Keep
                              </button>
                            </>
                          ) : (
                            <button type="button" disabled={busy} onClick={() => setConfirmDeleteId(p.id)} className="btn-soft !min-h-[38px] !px-3 text-xs">
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            {hasMore && (
              <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="btn-soft self-center text-sm">
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            )}
          </section>
        </div>
      </div>

      {/* S-25: Edit promise within 24h */}
      <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit promise">
        <form onSubmit={saveEdit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Title
            <input className="field" maxLength={80} required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Little note
            <textarea className="field min-h-[80px] py-2" maxLength={280} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="btn-primary">Save</button>
            <button type="button" onClick={() => setEditing(null)} className="btn-soft">Cancel</button>
          </div>
        </form>
      </Sheet>

      {/* S-04: Mark promise kept (optional photo goes to Timeline) */}
      <Sheet open={Boolean(fulfilling)} onClose={() => setFulfilling(null)} title="Promise kept 💞">
        <form onSubmit={markPromiseKept} className="flex flex-col gap-3">
          <p className="text-sm text-ink-soft">
            Celebrate <strong>{fulfilling?.title}</strong>! You can optionally attach a photo to save it straight to our Timeline.
          </p>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Add a photo (optional)</span>
            <label className="file-drop-pill text-sm font-semibold text-ink">
              <PhotoUploadIcon className="h-5 w-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                {fulfillPhoto ? fulfillPhoto.name : 'Choose a keepsake photo'}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={(e: ChangeEvent<HTMLInputElement>) => setFulfillPhoto(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </label>
            {fulfillPhoto && (
              <button
                type="button"
                onClick={() => setFulfillPhoto(null)}
                className="inline-flex min-h-[34px] items-center gap-1 self-start rounded-full bg-card2 px-3 text-xs font-semibold text-ink-soft hover:text-ink"
              >
                <CloseIcon className="h-3.5 w-3.5" />
                <span>Remove photo</span>
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Saving…' : 'Mark kept 💞'}
            </button>
            <button type="button" onClick={() => setFulfilling(null)} className="btn-soft">
              Not yet
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
