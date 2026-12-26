import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { groupWishlistByOccasion, safeHttpUrl, type WishlistItemRow } from '../../lib/adventures'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const WISHLIST_COLUMNS = 'id, created_at, owner_id, title, link, note, occasion, revealed, got_it'

export function SecretWishlistTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  const [view, setView] = useState<'mine' | 'for-me'>('mine')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<WishlistItemRow | null>(null)
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [occasion, setOccasion] = useState('')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const loaded = useLoad<WishlistItemRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('wishlist_items')
        .select(WISHLIST_COLUMNS)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as WishlistItemRow[]
    },
    `adventures-wishlist|${meId}`,
  )

  useRealtimeTables(['wishlist_items'], () => {
    void loaded.reload()
  })

  const items = useMemo(() => loaded.data ?? [], [loaded.data])
  const myItems = useMemo(() => items.filter((i) => i.owner_id === meId), [items, meId])
  const forMeItems = useMemo(
    () => items.filter((i) => i.owner_id !== meId && i.revealed),
    [items, meId],
  )

  const myGroups = useMemo(() => groupWishlistByOccasion(myItems), [myItems])
  const forMeGroups = useMemo(() => groupWishlistByOccasion(forMeItems), [forMeItems])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  function openAdd() {
    setEditing(null)
    setTitle('')
    setLink('')
    setOccasion('')
    setNote('')
    setFormError('')
    setSheetOpen(true)
  }

  function openEdit(item: WishlistItemRow) {
    setEditing(item)
    setTitle(item.title)
    setLink(item.link ?? '')
    setOccasion(item.occasion ?? '')
    setNote(item.note ?? '')
    setFormError('')
    setSheetOpen(true)
  }

  async function saveItem(e: FormEvent) {
    e.preventDefault()
    if (busy || !meId) return
    const trimmedTitle = title.trim()
    const rawLink = link.trim()
    const trimmedOcc = occasion.trim()
    const trimmedNote = note.trim()

    if (!trimmedTitle || trimmedTitle.length > 120) {
      setFormError('Give your wish a short title (1–120 characters).')
      return
    }
    let cleanLink: string | null = null
    if (rawLink) {
      cleanLink = safeHttpUrl(rawLink)
      if (!cleanLink) {
        setFormError('Links must start with http:// or https://.')
        return
      }
    }
    if (trimmedOcc.length > 60) {
      setFormError('Keep the occasion under 60 characters.')
      return
    }
    if (trimmedNote.length > 400) {
      setFormError('Keep the note under 400 characters.')
      return
    }

    setBusy(true)
    setFormError('')
    try {
      if (editing) {
        const { error } = await supabase
          .from('wishlist_items')
          .update({
            title: trimmedTitle,
            link: cleanLink,
            occasion: trimmedOcc || null,
            note: trimmedNote || null,
          })
          .eq('id', editing.id)
        if (error) throw error
        show({ message: 'Wishlist item updated ✨' })
      } else {
        const { error } = await supabase.from('wishlist_items').insert({
          title: trimmedTitle,
          link: cleanLink,
          occasion: trimmedOcc || null,
          note: trimmedNote || null,
          revealed: false,
        })
        if (error) throw error
        show({ message: 'Saved privately to your wishlist 🤫' })
      }
      setSheetOpen(false)
      softHaptic()
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      setFormError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function toggleReveal(item: WishlistItemRow) {
    const next = !item.revealed
    try {
      const { error } = await supabase
        .from('wishlist_items')
        .update({ revealed: next })
        .eq('id', item.id)
      if (error) throw error
      softHaptic()
      show({ message: next ? `Revealed "${item.title}" to ${otherName} 🎁` : 'Hidden privately again.' })
      if (next) {
        void sendPushNotice({
          type: 'wishlist',
          title: `🎁 ${myName} revealed a wishlist item`,
          body: 'Peek inside Secret Wishlist!',
          url: PATHS.wishlist,
          tag: `wishlist-${item.id}`,
        })
      }
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function revealOccasion(groupLabel: string, groupItems: WishlistItemRow[]) {
    const ids = groupItems.filter((i) => !i.revealed).map((i) => i.id)
    if (ids.length === 0) return
    try {
      const { error } = await supabase
        .from('wishlist_items')
        .update({ revealed: true })
        .in('id', ids)
      if (error) throw error
      softHaptic()
      show({ message: `Revealed all ${ids.length} items for ${groupLabel} 🎁` })
      void sendPushNotice({
        type: 'wishlist',
        title: `🎁 ${myName} revealed their ${groupLabel} wishlist`,
        body: `${ids.length} items are ready to peek at!`,
        url: PATHS.wishlist,
        tag: `wishlist-${ids[0]}`,
      })
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function toggleGotIt(item: WishlistItemRow) {
    const next = !item.got_it
    try {
      // Non-owners can ONLY update got_it (enforced by wishlist_items_guard).
      const { error } = await supabase
        .from('wishlist_items')
        .update({ got_it: next })
        .eq('id', item.id)
      if (error) throw error
      softHaptic()
      show({ message: next ? `Marked "${item.title}" as got it! 🎁` : 'Unmarked.' })
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function deleteItem(item: WishlistItemRow) {
    if (item.owner_id !== meId) return
    try {
      const { data, error } = await supabase.from('wishlist_items').delete().eq('id', item.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        show({ message: 'Wishlist item removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Secret Wishlist</h2>
          <p className="text-sm text-ink-soft">
            Items stay completely private to you until you reveal them individually or by occasion.
          </p>
        </div>
        <button type="button" className="btn-primary !px-4 text-sm" onClick={openAdd}>
          + Add wish
        </button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Wishlist view">
        <button
          type="button"
          aria-pressed={view === 'mine'}
          onClick={() => setView('mine')}
          className={view === 'mine' ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
        >
          My Wishlist ({myItems.length})
        </button>
        <button
          type="button"
          aria-pressed={view === 'for-me'}
          onClick={() => setView('for-me')}
          className={view === 'for-me' ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
        >
          Revealed for Me ({forMeItems.length})
        </button>
      </div>

      {view === 'mine' ? (
        myGroups.length === 0 ? (
          <EmptyState title="Your secret wishlist is empty">
            Tuck in gift ideas, books, or little experiences — {otherName} won&apos;t see them until you say so!
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-5">
            {myGroups.map((group) => {
              const hiddenCount = group.items.filter((i) => !i.revealed).length
              return (
                <section key={group.label} className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-heading text-lg font-semibold">
                      {group.occasion ? `🎀 ${group.label}` : '✨ Anytime'}
                    </h3>
                    {group.occasion && hiddenCount > 0 && (
                      <button
                        type="button"
                        className="btn-soft !px-4 text-xs"
                        onClick={() => void revealOccasion(group.label, group.items)}
                      >
                        Reveal all for {group.label}
                      </button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {group.items.map((item) => {
                      const safeLink = safeHttpUrl(item.link)
                      return (
                        <article key={item.id} className="card flex flex-col gap-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className={item.revealed ? 'quiz-badge-match' : 'day-of-us-stamp'}>
                              {item.revealed ? 'Revealed' : 'Private 🤫'}
                            </span>
                            {item.got_it && (
                              <span className="rounded-full bg-card2 px-2.5 py-0.5 text-xs font-bold text-ink">
                                Got it 🎁
                              </span>
                            )}
                          </div>
                          <h4 className="text-base font-semibold text-ink">{item.title}</h4>
                          {item.note && <p className="text-sm text-ink-soft">{item.note}</p>}
                          {safeLink && (
                            <a
                              href={safeLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-fit text-sm font-semibold text-primary underline"
                            >
                              Open link ↗
                            </a>
                          )}
                          <div className="mt-auto flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              aria-pressed={item.revealed}
                              className={item.revealed ? 'btn-soft !px-3 text-xs' : 'btn-primary !px-3 text-xs'}
                              onClick={() => void toggleReveal(item)}
                            >
                              {item.revealed ? 'Hide again' : 'Reveal'}
                            </button>
                            <button type="button" className="btn-soft !px-3 text-xs" onClick={() => openEdit(item)}>
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn-soft !px-3 text-xs"
                              aria-label={`Delete ${item.title}`}
                              onClick={() => void deleteItem(item)}
                            >
                              Delete
                            </button>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        )
      ) : forMeGroups.length === 0 ? (
        <EmptyState title="Nothing revealed yet">
          When {otherName} shares items from their wishlist, they&apos;ll appear right here!
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-5">
          {forMeGroups.map((group) => (
            <section key={group.label} className="flex flex-col gap-3">
              <h3 className="font-heading text-lg font-semibold">
                {group.occasion ? `🎀 ${group.label}` : '✨ Anytime'}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {group.items.map((item) => {
                  const safeLink = safeHttpUrl(item.link)
                  return (
                    <article key={item.id} className="card flex flex-col gap-2.5">
                      <h4 className="text-base font-semibold text-ink">{item.title}</h4>
                      {item.note && <p className="text-sm text-ink-soft">{item.note}</p>}
                      {safeLink && (
                        <a
                          href={safeLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-fit text-sm font-semibold text-primary underline"
                        >
                          Open link ↗
                        </a>
                      )}
                      <div className="mt-auto pt-1">
                        <button
                          type="button"
                          aria-pressed={item.got_it}
                          className={item.got_it ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
                          onClick={() => void toggleGotIt(item)}
                        >
                          {item.got_it ? 'Got it ✓ 🎁' : 'Got it / done 🎁'}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing ? 'Edit wishlist item' : 'Add a secret wish'}
        autoFocusField={false}
      >
        <form data-typing-box="true" className="flex flex-col gap-3" onSubmit={(e) => void saveItem(e)}>
          <div className="flex flex-col gap-1">
            <label htmlFor="wish-title" className="text-sm font-semibold text-ink">
              What would you love?
            </label>
            <input
              id="wish-title"
              type="text"
              maxLength={120}
              className="field"
              placeholder="Soft knit scarf"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="wish-occasion" className="text-sm font-semibold text-ink">
              Occasion (optional)
            </label>
            <input
              id="wish-occasion"
              type="text"
              maxLength={60}
              className="field"
              placeholder="Birthday, Winter, Just because…"
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="wish-link" className="text-sm font-semibold text-ink">
              Link (optional, https:// only)
            </label>
            <input
              id="wish-link"
              type="text"
              className="field"
              placeholder="https://example.com/item"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="wish-note" className="text-sm font-semibold text-ink">
              Note (optional)
            </label>
            <textarea
              id="wish-note"
              rows={2}
              maxLength={400}
              className="field min-h-[72px]"
              placeholder="Preferred color, size, or hint…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-soft" onClick={() => setSheetOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Saving…' : editing ? 'Save changes' : 'Save privately'}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
