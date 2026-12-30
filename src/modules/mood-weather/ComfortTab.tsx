import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { CloseIcon, PlusIcon } from '../../components/CuteIcons'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

interface ComfortItem {
  id: string
  owner_id: string
  text: string
}

interface CarePackage {
  id: string
  from_id: string
  type: string
  item: string | null
  note: string | null
  created_at: string
  seen_at: string | null
}

interface ComfortData {
  items: ComfortItem[]
  packages: CarePackage[]
}

export function ComfortTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const [newItem, setNewItem] = useState('')
  const [sendingItemId, setSendingItemId] = useState<string | null>(null)
  const [packageNote, setPackageNote] = useState('')
  const [busy, setBusy] = useState(false)
  const sendFormRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!sendingItemId) return
    return scrollPanelIntoView(sendFormRef.current)
  }, [sendingItemId])

  const meId = profile?.id ?? ''
  const loaded = useLoad<ComfortData>(
    async () => {
      if (!meId) return { items: [], packages: [] }
      const [itemsRes, pkgRes] = await Promise.all([
        supabase.from('comfort_items').select('id, owner_id, text').order('created_at', { ascending: true }),
        supabase
          .from('feelings')
          .select('id, from_id, type, item, note, created_at, seen_at')
          .eq('type', 'care-package')
          .eq('to_id', meId)
          .order('created_at', { ascending: false })
          .limit(20),
      ])
      if (itemsRes.error) throw itemsRes.error
      if (pkgRes.error) throw pkgRes.error
      return {
        items: (itemsRes.data ?? []) as ComfortItem[],
        packages: (pkgRes.data ?? []) as CarePackage[],
      }
    },
    `comfort|${meId}`,
    30_000,
  )

  useRealtimeTables(['comfort_items', 'feelings'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />
  if (loaded.loading && !loaded.data) {
    return (
      <div className="flex flex-col gap-4" aria-hidden="true">
        <div className="h-32 animate-pulse rounded-card bg-card" />
        <div className="h-32 animate-pulse rounded-card bg-card" />
      </div>
    )
  }

  const items = loaded.data?.items ?? []
  const packages = loaded.data?.packages ?? []
  const myItems = items.filter((i) => i.owner_id === profile.id)
  const otherItems = other ? items.filter((i) => i.owner_id === other.id) : []

  async function markSeen(id: string) {
    setBusy(true)
    const { error } = await supabase.from('feelings').update({ seen_at: new Date().toISOString() }).eq('id', id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    await loaded.reload()
    await refresh()
  }

  async function sendPackage(e: FormEvent, itemText: string) {
    e.preventDefault()
    if (!other || busy) return
    setBusy(true)
    const { error } = await supabase.from('feelings').insert({
      to_id: other.id,
      type: 'care-package',
      item: itemText,
      note: packageNote.trim() || null,
    })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setSendingItemId(null)
    setPackageNote('')
    show({ message: `Care package on its way to ${preferredName(other)} 🎁` })
    void sendPushNotice({
      type: 'carePackages',
      title: `${preferredName(profile, 'Someone')} sent you a care package 🎁`,
      body: itemText,
      url: PATHS.comfort,
    })
  }

  async function addItem(e: FormEvent) {
    e.preventDefault()
    const cleaned = newItem.trim()
    if (!cleaned || busy) return
    setBusy(true)
    const { error } = await supabase.from('comfort_items').insert({ text: cleaned })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setNewItem('')
    await loaded.reload()
    show({ message: 'Added to your comfort menu 💗' })
  }

  async function removeItem(item: ComfortItem) {
    if (busy) return
    const originalIdx = items.findIndex((i) => i.id === item.id)
    setBusy(true)
    const { error } = await supabase.from('comfort_items').delete().eq('id', item.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    await loaded.reload()
    show({
      message: 'Removed from your list',
      actionLabel: 'Undo',
      durationMs: 10_000,
      onAction: () => {
        void (async () => {
          const { error: undoErr } = await supabase
            .from('comfort_items')
            .insert({ id: item.id, text: item.text, created_at: new Date(Date.now() - (items.length - Math.max(0, originalIdx)) * 1000).toISOString() })
          if (undoErr) {
            const { error: fallbackErr } = await supabase.from('comfort_items').insert({ text: item.text })
            if (fallbackErr) show({ message: SAVE_PROBLEM })
            else await loaded.reload()
          } else {
            await loaded.reload()
          }
        })()
      },
    })
  }

  return (
    <div className="flex flex-col gap-5">
      {loaded.failed && <LoadError compact onRetry={() => void loaded.reload()} />}
      {/* 1. Care packages for you */}
      <section aria-label="Care packages for you" className="card flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Care packages for you</h2>
        {packages.length === 0 ? (
          <p className="text-ink-soft">No care packages waiting right now 🎁</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {packages.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-bg p-4">
                <div className="flex flex-col gap-1">
                  <p className="font-heading text-base font-semibold">
                    <span aria-hidden="true">🎁 </span>
                    {p.item || 'A little care package'}
                  </p>
                  {p.note && (
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl text-ink">
                      “<LinkedText text={p.note} />”
                    </p>
                  )}
                  <p className="text-xs text-ink-soft">{whenLabel(p.created_at, profile.timezone)}</p>
                </div>
                {!p.seen_at ? (
                  <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => void markSeen(p.id)}>
                    Got it 💗
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">Received ✓</span>
                    {other && (
                      <button
                        type="button"
                        className="btn-soft !min-h-[36px] !px-3 text-xs"
                        onClick={() => {
                          void supabase
                            .from('feelings')
                            .insert({ to_id: other.id, type: 'kiss', note: 'Thank you for the care package!' })
                            .then(({ error }) => {
                              if (!error) show({ message: `Sent a thank-you kiss to ${preferredName(other)} 😘` })
                            })
                        }}
                      >
                        Send a thank-you kiss 😘
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 2. Things that help the other person */}
      {other && (
        <section aria-label={`Things that help ${preferredName(other)}`} className="card flex flex-col gap-3">
          <h2 className="text-xl font-semibold">Things that help {preferredName(other)}</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick comfort ideas">
            {[
              'Forehead kisses',
              'Send me a voice note',
              'Bring me something sweet',
              'Just hold me',
              "Tell me it'll be okay",
              'Leave me be for an hour, then hug me',
            ].map((idea) => (
              <button
                key={idea}
                type="button"
                className="suggestion-chip"
                onClick={() => {
                  setSendingItemId('__custom__')
                  setPackageNote(idea)
                }}
              >
                <PlusIcon className="h-3.5 w-3.5 shrink-0" />
                <span>{idea}</span>
              </button>
            ))}
          </div>
          {sendingItemId === '__custom__' && (
            <form
              onSubmit={(e) => void sendPackage(e, packageNote.trim() || 'A little comfort')}
              className="flex flex-wrap gap-2 rounded-2xl bg-paper-tint p-3"
            >
              <input
                type="text"
                maxLength={280}
                value={packageNote}
                onChange={(e) => setPackageNote(e.target.value)}
                placeholder="Write a custom care package…"
                className="field min-w-[160px] flex-1 text-sm"
              />
              <button type="submit" disabled={busy || !packageNote.trim()} className="btn-primary !min-h-[40px] !px-4 text-xs">
                Send 🎁
              </button>
            </form>
          )}
          {otherItems.length === 0 ? (
            <p className="text-ink-soft">{preferredName(other)} hasn&apos;t added anything to their menu yet.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {otherItems.map((it) => {
                const open = sendingItemId === it.id
                return (
                  <li key={it.id} className="flex flex-col gap-3 rounded-2xl bg-bg p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{it.text}</span>
                      <button
                        type="button"
                        className="btn-soft text-sm"
                        aria-expanded={open}
                        disabled={busy}
                        onClick={() => {
                          setSendingItemId(open ? null : it.id)
                          setPackageNote('')
                        }}
                      >
                        Send 🎁
                      </button>
                    </div>
                    {open && (
                      <form
                        ref={sendFormRef}
                        onSubmit={(e) => void sendPackage(e, it.text)}
                        className="scroll-panel flex flex-col gap-2 border-t border-line pt-3"
                      >
                        <label className="flex flex-col gap-1 text-sm font-semibold">
                          Add a little note (optional)
                          <input
                            type="text"
                            className="field"
                            maxLength={280}
                            placeholder="Thinking of you…"
                            value={packageNote}
                            onChange={(e) => setPackageNote(e.target.value)}
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button type="submit" className="btn-primary text-sm" disabled={busy}>
                            Send care package
                          </button>
                          <button
                            type="button"
                            className="btn-soft text-sm"
                            onClick={() => {
                              setSendingItemId(null)
                              setPackageNote('')
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      {/* 3. My list */}
      <section aria-label="My comfort list" className="card flex flex-col gap-4">
        <h2 className="text-xl font-semibold">My list</h2>
        <p className="text-sm text-ink-soft">Things that help when you&apos;re feeling low or tired.</p>

        {myItems.length === 0 ? (
          <EmptyState bare title="Your comfort list is empty">Add a snack, a song, or a tiny thing that helps.</EmptyState>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {myItems.map((it) => (
              <li key={it.id} className="inline-flex items-center gap-1 rounded-full bg-card2 pl-4 pr-1 text-sm font-semibold text-ink">
                <span>{it.text}</span>
                <button
                  type="button"
                  aria-label={`Remove ${it.text}`}
                  disabled={busy}
                  onClick={() => void removeItem(it)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-bg hover:text-ink"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={addItem} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex flex-1 flex-col gap-1 text-sm font-semibold">
            Something that helps me
            <input
              type="text"
              className="field"
              maxLength={80}
              placeholder="A voice note, a cozy movie…"
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary self-start sm:self-end" disabled={!newItem.trim() || busy}>
            Add
          </button>
        </form>
      </section>
    </div>
  )
}
