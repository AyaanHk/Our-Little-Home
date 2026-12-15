import { useEffect, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { FEELING_BUTTONS, feelingMetaFor, type FeelingButtonMeta, type FeelingRow } from '../../lib/reachOut'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

export function SendFeelingTab() {
  const { profile, other } = useAuth()
  const { refresh, realtimeTick } = useCornerData()
  const { show } = useToast()
  const [busy, setBusy] = useState(false)

  const meId = profile?.id ?? ''
  const loaded = useLoad<FeelingRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('feelings')
        .select('id, created_at, from_id, to_id, type, seen_at')
        .neq('type', 'care-package')
        .order('created_at', { ascending: false })
        .limit(25)
      if (error) throw error
      return (data ?? []) as FeelingRow[]
    },
    `feelings|${meId}`,
  )

  useEffect(() => {
    if (realtimeTick > 0) void loaded.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeTick])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const history = loaded.data ?? []

  async function sendFeeling(item: FeelingButtonMeta) {
    if (!other || busy) return
    setBusy(true)
    const { error } = await supabase.from('feelings').insert({
      to_id: other.id,
      type: item.type,
    })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    show({ message: `${item.label} sent to ${otherName} ${item.emoji}` })
    void sendPushNotice({
      type: 'feelings',
      title: `${myName} ${item.receivedPhrase} ${item.emoji}`,
      body: 'Open Reach Out to feel the warmth.',
      url: PATHS.sendFeeling,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function markSeen(id: string) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase
      .from('feelings')
      .update({ seen_at: new Date().toISOString() })
      .eq('id', id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    await Promise.all([loaded.reload(), refresh()])
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Send a little warmth</h2>
          <p className="text-sm text-ink-soft">
            {other
              ? `One tap sends a floating animation straight to ${otherName}'s screen.`
              : 'Once both of you have signed in, you can send feelings here.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {FEELING_BUTTONS.map((item) => (
            <button
              key={item.type}
              type="button"
              disabled={busy || !other}
              onClick={() => void sendFeeling(item)}
              className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-2xl bg-card2 px-3 py-3 text-center font-heading text-sm font-semibold text-ink shadow-soft transition-transform active:scale-95 disabled:opacity-60"
            >
              <span aria-hidden="true" className="text-2xl leading-none">
                {item.emoji}
              </span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Recent feelings</h2>
        {loaded.loading && !loaded.data ? (
          <div className="h-24 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
        ) : history.length === 0 ? (
          <EmptyState title="No feelings sent yet">
            Tap any button above to send a gentle hug, star, or hello.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.map((row) => {
              const meta = feelingMetaFor(row.type)
              if (!meta) return null
              const isMine = row.from_id === profile.id
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-bg px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className="text-2xl leading-none">
                      {meta.emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        {isMine ? `You sent ${meta.sentPhrase}` : `${otherName} ${meta.receivedPhrase}`}
                      </p>
                      <p className="text-xs text-ink-soft">
                        {whenLabel(row.created_at, profile.timezone)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {row.seen_at ? (
                      <span className="rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                        ✓ Seen
                      </span>
                    ) : isMine ? (
                      <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
                        Waiting…
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void markSeen(row.id)}
                        className="btn-primary !min-h-[44px] !px-4 text-sm"
                      >
                        Got it 💗
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
