import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import {
  WISHLIST_DELETE_WINDOW_MS,
  WISHLIST_EDIT_WINDOW_MS,
  canDeleteWishlistItem,
  canEditWishlistItem,
  groupWishlistByOccasion,
  safeHttpUrl,
  type WishlistItemRow,
} from '../../lib/adventures'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const WISHLIST_COLUMNS = 'id, created_at, owner_id, title, link, note, occasion, revealed, got_it'

type RevealConfirm =
  | { kind: 'single'; item: WishlistItemRow }
  | { kind: 'occasion'; label: string; items: WishlistItemRow[] }

export function SecretWishlistTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  const [view, setView] = useState<'mine' | 'for-me'>('mine')
  const [filterOpen, setFilterOpen] = useState(false)
  const [selectedOccasion, setSelectedOccasion] = useState('__all__')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<WishlistItemRow | null>(null)
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [occasion, setOccasion] = useState('')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmReveal, setConfirmReveal] = useState<RevealConfirm | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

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
  const activeGroups = view === 'mine' ? myGroups : forMeGroups
  const occKeyOf = (g: { occasion: string }) => (g.occasion ? g.occasion.toLowerCase() : '__anytime__')
  const visibleGroups = useMemo(() => {
    if (selectedOccasion === '__all__') return activeGroups
    return activeGroups.filter((g) => occKeyOf(g) === selectedOccasion)
  }, [activeGroups, selectedOccasion])

  useEffect(() => {
    if (selectedOccasion === '__all__') return
    const exists = activeGroups.some((g) => occKeyOf(g) === selectedOccasion)
    if (!exists) setSelectedOccasion('__all__')
  }, [activeGroups, selectedOccasion])

  useEffect(() => {
    let nextCutoff = Infinity
    for (const item of myItems) {
      const createdMs = Date.parse(item.created_at)
      if (!Number.isFinite(createdMs)) continue
      const editUntil = createdMs + WISHLIST_EDIT_WINDOW_MS
      const deleteUntil = createdMs + WISHLIST_DELETE_WINDOW_MS
      if (!item.revealed && nowMs <= editUntil && editUntil < nextCutoff) nextCutoff = editUntil
      if (nowMs <= deleteUntil && deleteUntil < nextCutoff) nextCutoff = deleteUntil
    }
    if (!Number.isFinite(nextCutoff)) return
    const delay = nextCutoff - nowMs + 50
    if (delay > 24 * 60 * 60 * 1000 + 5000) return
    const timer = window.setTimeout(() => setNowMs(Date.now()), Math.max(50, delay))
    return () => window.clearTimeout(timer)
  }, [myItems, nowMs])

  const nowDate = new Date(nowMs)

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
    if (!canEditWishlistItem(item, meId, new Date())) {
      setNowMs(Date.now())
      show({
        message: item.revealed
          ? 'Revealed wishes can no longer be edited.'
          : 'Secret wishes can only be edited within 24 hours of adding.',
      })
      return
    }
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

    if (editing && !canEditWishlistItem(editing, meId, new Date())) {
      setNowMs(Date.now())
      setFormError(
        editing.revealed
          ? 'Revealed wishes can no longer be edited.'
          : 'Secret wishes can only be edited within 24 hours of adding.',
      )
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
    } catch (err) {
      const msg = (err as { message?: string } | null)?.message ?? ''
      if (/revealed wishlist items cannot be edited/i.test(msg)) {
        setFormError('Revealed wishes can no longer be edited.')
      } else if (/24 hours/i.test(msg)) {
        setFormError('Secret wishes can only be edited within 24 hours of adding.')
      } else {
        setFormError(SAVE_PROBLEM)
      }
    } finally {
      setBusy(false)
    }
  }

  async function confirmAndReveal() {
    if (!confirmReveal || busy) return
    setBusy(true)
    try {
      if (confirmReveal.kind === 'single') {
        const { item } = confirmReveal
        if (item.revealed) {
          setConfirmReveal(null)
          return
        }
        const { error } = await supabase
          .from('wishlist_items')
          .update({ revealed: true })
          .eq('id', item.id)
        if (error) throw error
        setConfirmReveal(null)
        softHaptic()
        show({ message: `Revealed "${item.title}" to ${otherName} 🎁` })
        void sendPushNotice({
          type: 'wishlist',
          title: `🎁 ${myName} revealed a wishlist item`,
          body: 'Peek inside Secret Wishlist!',
          url: PATHS.wishlist,
          tag: `wishlist-${item.id}`,
        })
      } else {
        const { label, items: groupItems } = confirmReveal
        const ids = groupItems.filter((i) => !i.revealed).map((i) => i.id)
        if (ids.length === 0) {
          setConfirmReveal(null)
          return
        }
        const { error } = await supabase
          .from('wishlist_items')
          .update({ revealed: true })
          .in('id', ids)
        if (error) throw error
        setConfirmReveal(null)
        softHaptic()
        show({ message: `Revealed all ${ids.length} items for ${label} 🎁` })
        void sendPushNotice({
          type: 'wishlist',
          title: `🎁 ${myName} revealed their ${label} wishlist`,
          body: `${ids.length} items are ready to peek at!`,
          url: PATHS.wishlist,
          tag: `wishlist-${ids[0]}`,
        })
      }
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    } finally {
      setBusy(false)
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
    if (!canDeleteWishlistItem(item, meId, new Date())) {
      setNowMs(Date.now())
      show({ message: 'Secret wishes can only be deleted within 24 hours of adding.' })
      return
    }
    try {
      const { data, error } = await supabase.from('wishlist_items').delete().eq('id', item.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        show({ message: 'Wishlist item removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch (err) {
      const msg = (err as { message?: string } | null)?.message ?? ''
      show({
        message: /24 hours/i.test(msg)
          ? 'Secret wishes can only be deleted within 24 hours of adding.'
          : SAVE_PROBLEM,
      })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Secret Wishlist</h2>
          <p className="text-sm text-ink-soft">
            Items stay completely private until you reveal them (permanent once revealed). You can edit or delete wishes for 24 hours after adding.
          </p>
        </div>
        <button type="button" className="btn-primary !px-4 text-sm" onClick={openAdd}>
          + Add wish
        </button>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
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

          {activeGroups.length > 0 && (
            <button
              type="button"
              aria-expanded={filterOpen}
              aria-label="Filter wishes by occasion"
              onClick={() => setFilterOpen((o) => !o)}
              className={
                filterOpen || selectedOccasion !== '__all__'
                  ? 'btn-primary !min-h-[44px] shrink-0 !px-3.5 text-xs'
                  : 'btn-soft !min-h-[44px] shrink-0 !px-3.5 text-xs'
              }
            >
              <svg
                viewBox="0 0 20 20"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 5h14M6 10h8M9 15h2" />
              </svg>
              <span>
                {selectedOccasion === '__all__'
                  ? 'Filter'
                  : activeGroups.find((g) => occKeyOf(g) === selectedOccasion)?.label ?? 'Filter'}
              </span>
            </button>
          )}
        </div>

        {filterOpen && activeGroups.length > 0 && (
          <div
            role="group"
            aria-label="Filter by occasion"
            className="wishlist-filter-strip flex flex-nowrap items-center gap-2 pb-1"
          >
            <button
              type="button"
              aria-pressed={selectedOccasion === '__all__'}
              onClick={() => setSelectedOccasion('__all__')}
              className={
                selectedOccasion === '__all__'
                  ? 'pill-tab !min-h-[40px] shrink-0 bg-primary text-on-primary shadow-soft text-xs'
                  : 'pill-tab !min-h-[40px] shrink-0 bg-card2 text-xs'
              }
            >
              All ({view === 'mine' ? myItems.length : forMeItems.length})
            </button>
            {activeGroups.map((g) => {
              const key = occKeyOf(g)
              const active = selectedOccasion === key
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedOccasion(key)}
                  className={
                    active
                      ? 'pill-tab !min-h-[40px] shrink-0 bg-primary text-on-primary shadow-soft text-xs'
                      : 'pill-tab !min-h-[40px] shrink-0 bg-card2 text-xs'
                  }
                >
                  {g.occasion ? `🎀 ${g.label}` : '✨ Anytime'} ({g.items.length})
                </button>
              )
            })}
          </div>
        )}
      </div>

      {view === 'mine' ? (
        visibleGroups.length === 0 ? (
          <EmptyState title="Your secret wishlist is empty">
            Tuck in gift ideas, books, or little experiences — {otherName} won&apos;t see them until you say so!
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-5">
            {visibleGroups.map((group) => {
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
                        onClick={() => setConfirmReveal({ kind: 'occasion', label: group.label, items: group.items })}
                      >
                        Reveal all for {group.label}
                      </button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {group.items.map((item) => {
                      const safeLink = safeHttpUrl(item.link)
                      const canEdit = canEditWishlistItem(item, meId, nowDate)
                      const canDelete = canDeleteWishlistItem(item, meId, nowDate)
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
                          {item.note && (
                            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-ink-soft">
                              <LinkedText text={item.note} />
                            </p>
                          )}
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
                          {(!item.revealed || canEdit || canDelete) && (
                            <div className="mt-auto flex flex-wrap gap-2 pt-1">
                              {!item.revealed && (
                                <button
                                  type="button"
                                  className="btn-primary !px-3 text-xs"
                                  onClick={() => setConfirmReveal({ kind: 'single', item })}
                                >
                                  Reveal
                                </button>
                              )}
                              {canEdit && (
                                <button type="button" className="btn-soft !px-3 text-xs" onClick={() => openEdit(item)}>
                                  Edit
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  className="btn-soft !px-3 text-xs"
                                  aria-label={`Delete ${item.title}`}
                                  onClick={() => void deleteItem(item)}
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        )
      ) : visibleGroups.length === 0 ? (
        <EmptyState title="Nothing revealed yet">
          When {otherName} shares items from their wishlist, they&apos;ll appear right here!
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-5">
          {visibleGroups.map((group) => (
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
                      {item.note && (
                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-ink-soft">
                          <LinkedText text={item.note} />
                        </p>
                      )}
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
              placeholder="Soft knit scarf…"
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
              placeholder="https://example.com/item…"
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

      <Sheet
        open={Boolean(confirmReveal)}
        onClose={() => {
          if (!busy) setConfirmReveal(null)
        }}
        title={
          confirmReveal?.kind === 'occasion'
            ? `Reveal all for ${confirmReveal.label}?`
            : 'Reveal this wish?'
        }
        autoFocusField={false}
      >
        {confirmReveal && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-ink-soft">
              {confirmReveal.kind === 'occasion'
                ? `Once you reveal all ${confirmReveal.items.filter((i) => !i.revealed).length} hidden wishes for ${confirmReveal.label} to ${otherName}, they can't be hidden or edited again.`
                : `Once you reveal "${confirmReveal.item.title}" to ${otherName}, it can't be hidden or edited again.`}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn-soft"
                disabled={busy}
                onClick={() => setConfirmReveal(null)}
              >
                Keep secret
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void confirmAndReveal()}
              >
                {busy ? 'Revealing…' : 'Yes, reveal permanently 🎁'}
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}
