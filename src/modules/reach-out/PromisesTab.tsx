import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { markModuleSeen } from '../../lib/cornerData'
import { SAVE_PROBLEM } from '../../lib/errors'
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
import { supabase } from '../../lib/supabase'
import { daysUntil, formatShortDate, todayIn, whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 30

export function PromisesTab() {
  const { profile, other, settings } = useAuth()
  const { data: corner, refresh } = useCornerData()
  const { show } = useToast()
  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmRedeemId, setConfirmRedeemId] = useState<string | null>(null)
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
        .select('id, created_at, from_id, to_id, title, description, expires_at, redeemed_at')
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

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const latestRows = loaded.data?.rows ?? []
  const seenIds = new Set(latestRows.map((r) => r.id))
  const all = [...latestRows, ...olderRows.filter((r) => !seenIds.has(r.id))]
  const hasMore = hasMoreOlder ?? Boolean(loaded.data?.hasMore)

  const forMe = all.filter((p) => p.to_id === profile.id)
  const fromMe = all.filter((p) => p.from_id === profile.id)
  const minDate = todayIn(profile.timezone)

  // #6 Gentle "promise of the week" nudge for an active coupon expiring within 7 days.
  const expiringSoon = forMe
    .filter((p) => {
      if (p.redeemed_at || !p.expires_at || isPromiseExpired(p)) return false
      const d = daysUntil(p.expires_at, profile.timezone)
      return d >= 0 && d <= 7
    })
    .sort((a, b) => Date.parse(a.expires_at!) - Date.parse(b.expires_at!))[0] ?? null

  async function createPromise(e: FormEvent) {
    e.preventDefault()
    if (!other || busy || !profile) return
    const cleanedTitle = title.trim()
    if (!cleanedTitle) {
      setFormError('Give your promise a short title first.')
      return
    }
    let expiresAt: string | null = null
    if (expiryDate) {
      // C4: interpret the chosen calendar date as 23:59:59 in the creator's local timezone.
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
    setTitle('')
    setDescription('')
    setExpiryDate('')
    show({ message: `Promise tucked into ${otherName}'s shelf 🎟️` })
    void sendPushNotice({
      type: 'promises',
      tag: createdId ? `promise-${createdId}` : undefined,
      title: formatPushTitle('promise', myName),
      body: 'Open Little Promises to see your new ticket.',
      url: PATHS.promises,
    })
    await Promise.all([loaded.reload(), refresh()])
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
    show({ message: `Redeemed "${p.title}" ✨` })
    void sendPushNotice({
      type: 'promises',
      title: formatPushTitle('promise-redeemed', myName),
      body: p.title,
      url: PATHS.promises,
    })
    await Promise.all([loaded.reload(), refresh()])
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
    const offset = all.length
    const { data, error } = await supabase
      .from('promises')
      .select('id, created_at, from_id, to_id, title, description, expires_at, redeemed_at')
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE)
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
      <ReachOutHeader />

      {expiringSoon && (
        <section
          aria-label="Promise of the week"
          className="card pop-in flex flex-wrap items-center justify-between gap-3 bg-card2"
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              ✨ Promise of the week
            </p>
            <p className="font-heading text-lg font-semibold text-ink">{expiringSoon.title}</p>
            <p className="text-xs text-ink-soft">
              Expires {formatShortDate(expiringSoon.expires_at!, profile.timezone)} — don&apos;t let this ticket slip away!
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void redeemPromise(expiringSoon)}
            className="btn-primary shrink-0 text-sm"
          >
            Redeem 🎟️
          </button>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start">
      <form onSubmit={createPromise} className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Give a little promise</h2>
          <p className="text-sm text-ink-soft">
            {other
              ? `Create a cozy coupon ${otherName} can redeem anytime.`
              : 'Once both of you have signed in, you can leave promises here.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Starter promise ideas">
          {PROMISE_PRESETS.map((preset) => (
            <button
              key={preset.title}
              type="button"
              disabled={!other || busy}
              onClick={() => {
                setTitle(preset.title)
                setDescription(preset.description)
                setFormError('')
              }}
              className="btn-soft h-full !min-h-[44px] justify-start !rounded-2xl !px-3 !py-2.5 text-left text-sm leading-snug"
            >
              <span aria-hidden="true" className="shrink-0">🎟️</span>
              <span>{preset.title}</span>
            </button>
          ))}
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Promise title
          <input
            className="field"
            maxLength={80}
            required
            placeholder="e.g. One free hug"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={!other || busy}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Little note (optional)
          <textarea
            className="field min-h-[84px] py-3"
            maxLength={280}
            placeholder="Any sweet details…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={!other || busy}
          />
        </label>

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

        {formError && (
          <p role="alert" className="text-sm font-semibold text-primary">
            {formError}
          </p>
        )}

        <button type="submit" disabled={!other || busy} className="btn-primary self-start">
          Give promise 🎟️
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
              return (
                <li
                  key={p.id}
                  className="promise-coupon promise-ticket flex flex-col justify-between gap-3 rounded-2xl bg-bg p-4"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-heading text-lg font-semibold text-ink">{p.title}</h3>
                      {p.redeemed_at ? (
                        <span className="stamp shrink-0 rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                          Fulfilled · {formatShortDate(p.redeemed_at, profile.timezone)} ✨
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
                      {p.redeemed_at ? ` · Redeemed ${whenLabel(p.redeemed_at, profile.timezone)}` : ''}
                    </p>
                  </div>

                  {!p.redeemed_at && !expired && (
                    confirmRedeemId === p.id ? (
                      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Confirm redeem ${p.title}`}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setConfirmRedeemId(null)
                            void redeemPromise(p)
                          }}
                          className="btn-primary !min-h-[44px] !px-4 text-sm"
                        >
                          Redeem now 🎟️
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmRedeemId(null)}
                          className="btn-soft !min-h-[44px] !px-4 text-sm"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmRedeemId(p.id)}
                        className="btn-primary self-start text-sm"
                      >
                        Redeem 🎟️
                      </button>
                    )
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="text-xl font-semibold">From you</h2>
        {fromMe.length === 0 ? (
          <p className="text-sm text-ink-soft">Promises you give will be tracked right here.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {fromMe.map((p) => {
              const expired = isPromiseExpired(p)
              return (
                <li
                  key={p.id}
                  className="promise-coupon promise-ticket flex flex-col justify-between gap-3 rounded-2xl bg-bg p-4"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-heading text-lg font-semibold text-ink">{p.title}</h3>
                      {p.redeemed_at ? (
                        <span className="stamp shrink-0 rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                          Fulfilled · {formatShortDate(p.redeemed_at, profile.timezone)} ✨
                        </span>
                      ) : expired ? (
                        <span className="shrink-0 rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
                          Expired
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
                          Active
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
                    <div className="flex flex-wrap items-center gap-2">
                      {confirmDeleteId === p.id ? (
                        <>
                          <span className="text-xs text-ink-soft">Remove this promise?</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void removePromise(p.id)}
                            className="btn-primary !min-h-[44px] !px-4 text-xs"
                          >
                            Yes, remove
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="btn-soft !min-h-[44px] !px-4 text-xs"
                          >
                            Keep
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="btn-soft !min-h-[44px] !px-4 text-xs"
                        >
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
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMore()}
            className="btn-soft self-center text-sm"
          >
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        )}
      </section>
      </div>
      </div>
    </div>
  )
}
