import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushDismiss, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { PROMISE_PRESETS, isPromiseExpired, type PromiseRow } from '../../lib/reachOut'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn, whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

export function PromisesTab() {
  const { profile, other } = useAuth()
  const { refresh, realtimeTick } = useCornerData()
  const { show } = useToast()

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const meId = profile?.id ?? ''
  const loaded = useLoad<PromiseRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('promises')
        .select('id, created_at, from_id, to_id, title, description, expires_at, redeemed_at')
        .order('created_at', { ascending: false })
        .limit(50)
      if (error) throw error
      return (data ?? []) as PromiseRow[]
    },
    `promises|${meId}`,
  )

  useEffect(() => {
    if (realtimeTick > 0) void loaded.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeTick])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const all = loaded.data ?? []
  const forMe = all.filter((p) => p.to_id === profile.id)
  const fromMe = all.filter((p) => p.from_id === profile.id)
  const minDate = todayIn(profile.timezone)

  async function createPromise(e: FormEvent) {
    e.preventDefault()
    if (!other || busy) return
    const cleanedTitle = title.trim()
    if (!cleanedTitle) {
      setFormError('Give your promise a short title first.')
      return
    }
    let expiresAt: string | null = null
    if (expiryDate) {
      const endOfDay = new Date(`${expiryDate}T23:59:59Z`)
      if (!Number.isFinite(endOfDay.getTime()) || endOfDay.getTime() <= Date.now()) {
        setFormError('Pick an expiry date in the future, or leave it blank.')
        return
      }
      expiresAt = endOfDay.toISOString()
    }

    setFormError('')
    setBusy(true)
    const insertQuery = supabase.from('promises').insert({
      to_id: other.id,
      title: cleanedTitle,
      description: description.trim() || null,
      expires_at: expiresAt,
    })
    const insertRes = (
      typeof (insertQuery as { select?: unknown })?.select === 'function'
        ? await insertQuery.select('id').single()
        : await insertQuery
    ) as { data?: { id?: string } | null; error: { message?: string } | null }
    const { error } = insertRes
    const createdId = insertRes.data?.id
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    setTitle('')
    setDescription('')
    setExpiryDate('')
    show({ message: `Promise tucked into ${otherName}'s shelf 🎟️` })
    void sendPushNotice({
      type: 'promises',
      tag: createdId ? `promise-${createdId}` : undefined,
      title: `${myName} gave you a little promise 🎟️`,
      body: cleanedTitle,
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
    show({ message: `Redeemed "${p.title}" ✨` })
    void sendPushNotice({
      type: 'promises',
      title: `${myName} redeemed a promise ✨`,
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
    void sendPushDismiss(`promise-${id}`)
    await Promise.all([loaded.reload(), refresh()])
  }

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={createPromise} className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Give a little promise</h2>
          <p className="text-sm text-ink-soft">
            {other
              ? `Create a cozy coupon ${otherName} can redeem anytime.`
              : 'Once both of you have signed in, you can leave promises here.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Starter promise ideas">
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
              className="btn-soft !min-h-[44px] !px-4 text-sm"
            >
              🎟️ {preset.title}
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

      <section className="card flex flex-col gap-3">
        <h2 className="text-xl font-semibold">For you</h2>
        {loaded.loading && !loaded.data ? (
          <div className="h-24 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
        ) : forMe.length === 0 ? (
          <EmptyState title="No coupons waiting yet">
            Promises {otherName} gives you will appear here.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {forMe.map((p) => {
              const expired = isPromiseExpired(p)
              return (
                <li key={p.id} className="promise-coupon flex flex-col justify-between gap-3 rounded-2xl bg-bg p-4">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-heading text-lg font-semibold text-ink">{p.title}</h3>
                      {p.redeemed_at ? (
                        <span className="stamp shrink-0 rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                          Fulfilled ✨
                        </span>
                      ) : expired ? (
                        <span className="shrink-0 rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
                          Expired
                        </span>
                      ) : null}
                    </div>
                    {p.description && <p className="text-sm text-ink-soft">{p.description}</p>}
                    <p className="text-xs text-ink-soft">
                      From {otherName} · {whenLabel(p.created_at, profile.timezone)}
                      {p.expires_at && !p.redeemed_at ? ` · Expires ${formatShortDate(p.expires_at, profile.timezone)}` : ''}
                      {p.redeemed_at ? ` · Redeemed ${whenLabel(p.redeemed_at, profile.timezone)}` : ''}
                    </p>
                  </div>

                  {!p.redeemed_at && !expired && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void redeemPromise(p)}
                      className="btn-primary self-start text-sm"
                    >
                      Redeem 🎟️
                    </button>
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
                <li key={p.id} className="promise-coupon flex flex-col justify-between gap-3 rounded-2xl bg-bg p-4">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-heading text-lg font-semibold text-ink">{p.title}</h3>
                      {p.redeemed_at ? (
                        <span className="stamp shrink-0 rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                          Fulfilled ✨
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
                    {p.description && <p className="text-sm text-ink-soft">{p.description}</p>}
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
      </section>
    </div>
  )
}
