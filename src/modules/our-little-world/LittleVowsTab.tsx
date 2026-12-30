import { useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { LoveBurst } from '../../components/LoveBurst'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'

interface LittleVowRow {
  id: string
  created_at: string
  created_by: string
  body: string
  signed_a: boolean
  signed_b: boolean
  sort_order: number
}

/**
 * R-12: Our Little Vows — up to 20 dual-signed lines that hang in The Room and return on anniversaries.
 */
export function LittleVowsTab() {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const meId = profile?.id ?? ''
  const myRole = profile?.role ?? 'a'
  const otherName = preferredName(other, 'Your love')

  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [burst, setBurst] = useState(false)

  const loaded = useLoad<LittleVowRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('little_vows')
        .select('id, created_at, created_by, body, signed_a, signed_b, sort_order')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as LittleVowRow[]
    },
    `little-vows|${meId}`,
  )

  useRealtimeTables(['little_vows'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />
  const vows = loaded.data ?? []

  async function addVow(e: FormEvent) {
    e.preventDefault()
    const clean = body.trim()
    if (!clean || busy || vows.length >= 20) return
    setBusy(true)
    const { error } = await supabase.from('little_vows').insert({ body: clean, sort_order: vows.length })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setBody('')
    show({ message: `Added — waiting for ${otherName} to sign too ✍️` })
    await loaded.reload()
  }

  async function signVow(vow: LittleVowRow) {
    const patch = myRole === 'a' ? { signed_a: true } : { signed_b: true }
    const { error } = await supabase.from('little_vows').update(patch).eq('id', vow.id)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setBurst(true)
    show({ message: 'Signed by both of us! 💞' })
    await loaded.reload()
  }

  async function deleteVow(vow: LittleVowRow) {
    const { error } = await supabase.from('little_vows').delete().eq('id', vow.id)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: 'Vow removed.' })
    await loaded.reload()
  }

  return (
    <div className="relative flex flex-col gap-5">
      <LoveBurst kind="hearts" active={burst} onDone={() => setBurst(false)} />

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-semibold text-ink">Our little vows 💍</h2>
            <p className="text-xs text-ink-soft">Up to 20 gentle promises we both sign together ({vows.length}/20).</p>
          </div>
        </div>

        <form onSubmit={(e) => void addVow(e)} className="flex flex-wrap gap-2">
          <input
            type="text"
            maxLength={200}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={vows.length >= 20}
            placeholder="We will always say goodnight before sleeping…"
            className="field min-w-[200px] flex-1 text-sm"
          />
          <button type="submit" disabled={busy || !body.trim() || vows.length >= 20} className="btn-primary !px-5 text-sm">
            {busy ? 'Adding…' : 'Propose vow'}
          </button>
        </form>
      </section>

      {vows.length === 0 ? (
        <EmptyState title="Write your first little vow">
          Try: &ldquo;Never go to sleep without saying goodnight.&rdquo; Both of you sign it to frame it in The Room.
        </EmptyState>
      ) : (
        <ol className="flex flex-col gap-3">
          {vows.map((v, idx) => {
            const bothSigned = v.signed_a && v.signed_b
            const iSigned = myRole === 'a' ? v.signed_a : v.signed_b
            return (
              <li
                key={v.id}
                className="card flex flex-wrap items-center justify-between gap-3 border-2 border-paper-line bg-paper"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-bold text-ink-soft">#{idx + 1}</span>
                  <p className="font-hand text-2xl leading-snug text-ink">{v.body}</p>
                  <p className="mt-1 text-xs font-semibold text-ink-soft">
                    {bothSigned ? 'Signed by both of us 💞' : iSigned ? `Waiting for ${otherName}'s signature` : 'Ready for your signature'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!iSigned && (
                    <button type="button" className="btn-primary !min-h-[40px] !px-4 text-xs" onClick={() => void signVow(v)}>
                      Sign this vow ✍️
                    </button>
                  )}
                  {v.created_by === meId && (
                    <button type="button" className="btn-soft !min-h-[40px] !px-3 text-xs" onClick={() => void deleteVow(v)}>
                      Remove
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
