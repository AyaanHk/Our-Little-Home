import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { ChevronRightIcon } from '../../components/CuteIcons'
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
import { markModuleSeen } from '../../lib/cornerData'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const WISHLIST_COLUMNS =
  'id, created_at, owner_id, title, link, note, occasion, revealed, got_it, price_hint, fulfill_requested_by, fulfill_requested_at, fulfilled_at'

type RevealConfirm =
  | { kind: 'single'; item: WishlistItemRow }
  | { kind: 'occasion'; label: string; items: WishlistItemRow[] }

type StatusFilter = 'all' | 'private' | 'revealed' | 'pending' | 'fulfilled'

function occKeyOf(occasion: string | null | undefined): string {
  const raw = occasion?.trim() ?? ''
  return raw ? raw.toLowerCase() : '__anytime__'
}

export function SecretWishlistTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  useEffect(() => {
    if (!meId) return
    void markModuleSeen(meId, 'wishlist').then(() => refresh())
  }, [meId, refresh])

  const [view, setView] = useState<'mine' | 'for-me'>('mine')
  const [selectedOccasion, setSelectedOccasion] = useState('__all__')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [openDeckKey, setOpenDeckKey] = useState<string | null>(null)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<WishlistItemRow | null>(null)
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [occasion, setOccasion] = useState('')
  const [note, setNote] = useState('')
  const [priceHint, setPriceHint] = useState<'1' | '2' | '3' | ''>('')
  const [claimedIds, setClaimedIds] = useState<Set<string>>(new Set())
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const [confirmReveal, setConfirmReveal] = useState<RevealConfirm | null>(null)
  const [confirmFulfillRequest, setConfirmFulfillRequest] = useState<WishlistItemRow | null>(null)
  const [confirmFulfillApprove, setConfirmFulfillApprove] = useState<WishlistItemRow | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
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

  useRealtimeTables(['wishlist_items', 'wishlist_claims'], () => {
    void loaded.reload()
  })

  // S-39: load my own private "I'm on it" claims (never visible to the wish owner).
  useEffect(() => {
    if (!meId) return
    let alive = true
    try {
      const q = supabase.from('wishlist_claims').select('item_id')
      if (typeof q?.eq === 'function') {
        void q.eq('claimed_by', meId).then(({ data, error }) => {
          if (!alive || error || !Array.isArray(data)) return
          setClaimedIds(new Set((data as Array<{ item_id: string }>).map((r) => r.item_id)))
        })
      }
    } catch {
      // Safe fallback in unit test mocks.
    }
    return () => {
      alive = false
    }
  }, [meId])

  async function toggleClaim(item: WishlistItemRow) {
    if (!meId) return
    const already = claimedIds.has(item.id)
    if (already) {
      const { error } = await supabase.from('wishlist_claims').delete().eq('item_id', item.id)
      if (!error) {
        setClaimedIds((prev) => {
          const next = new Set(prev)
          next.delete(item.id)
          return next
        })
        show({ message: 'Unmarked quietly 🤫' })
      }
    } else {
      const { error } = await supabase.from('wishlist_claims').insert({ item_id: item.id })
      if (!error) {
        setClaimedIds((prev) => new Set([...prev, item.id]))
        show({ message: "Marked \"I'm on it\" — kept strictly secret! 🤫" })
      }
    }
  }

  const items = useMemo(() => loaded.data ?? [], [loaded.data])
  const myItems = useMemo(() => items.filter((i) => i.owner_id === meId), [items, meId])
  const forMeItems = useMemo(
    () => items.filter((i) => i.owner_id !== meId && i.revealed),
    [items, meId],
  )
  const viewItems = view === 'mine' ? myItems : forMeItems

  const allViewGroups = useMemo(() => groupWishlistByOccasion(viewItems), [viewItems])

  const filteredItems = useMemo(() => {
    return viewItems.filter((item) => {
      if (selectedOccasion !== '__all__' && occKeyOf(item.occasion) !== selectedOccasion) {
        return false
      }
      if (statusFilter === 'private') return !item.revealed
      if (statusFilter === 'revealed') return item.revealed && !item.got_it && !item.fulfill_requested_by
      if (statusFilter === 'pending') return !item.got_it && Boolean(item.fulfill_requested_by)
      if (statusFilter === 'fulfilled') return item.got_it
      return true
    })
  }, [viewItems, selectedOccasion, statusFilter])

  const visibleGroups = useMemo(() => groupWishlistByOccasion(filteredItems), [filteredItems])

  const activeDeck = useMemo(() => {
    if (!openDeckKey) return null
    return visibleGroups.find((g) => occKeyOf(g.occasion) === openDeckKey) ?? null
  }, [openDeckKey, visibleGroups])

  const activeFilterCount = (selectedOccasion !== '__all__' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0)

  useEffect(() => {
    if (selectedOccasion === '__all__') return
    const exists = allViewGroups.some((g) => occKeyOf(g.occasion) === selectedOccasion)
    if (!exists) setSelectedOccasion('__all__')
  }, [allViewGroups, selectedOccasion])

  useEffect(() => {
    if (view === 'for-me' && statusFilter === 'private') {
      setStatusFilter('all')
    }
  }, [view, statusFilter])

  useEffect(() => {
    if (openDeckKey && !activeDeck) setOpenDeckKey(null)
  }, [openDeckKey, activeDeck])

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
    setOpenDeckKey(null)
    setEditing(null)
    setTitle('')
    setLink('')
    setOccasion('')
    setNote('')
    setFormError('')
    setSheetOpen(true)
  }

  function openEdit(item: WishlistItemRow) {
    setOpenDeckKey(null)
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
            price_hint: priceHint || null,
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
          price_hint: priceHint || null,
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

  async function submitFulfillRequest() {
    if (!confirmFulfillRequest || busy) return
    const item = confirmFulfillRequest
    setBusy(true)
    try {
      const { error } = await supabase.rpc('request_wishlist_fulfill', { p_item: item.id })
      if (error) throw error
      setConfirmFulfillRequest(null)
      softHaptic()
      show({ message: `Sent to ${otherName} to confirm ✨` })
      void sendPushNotice({
        type: 'wishlist',
        title: `🎁 ${myName} marked "${item.title}" fulfilled`,
        body: 'Open Secret Wishlist to approve & complete it!',
        url: PATHS.wishlist,
        tag: `wishlist-${item.id}`,
      })
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    } finally {
      setBusy(false)
    }
  }

  async function respondFulfill(item: WishlistItemRow, approve: boolean) {
    if (busy) return
    setBusy(true)
    try {
      const { error } = await supabase.rpc('respond_wishlist_fulfill', { p_item: item.id, p_approve: approve })
      if (error) throw error
      if (approve) setConfirmFulfillApprove(null)
      softHaptic()
      if (approve) {
        show({ message: 'Wish came true! 🎁💗' })
        void sendPushNotice({
          type: 'wishlist',
          title: `✨ ${myName} confirmed "${item.title}" fulfilled!`,
          body: 'That wish is officially complete.',
          url: PATHS.wishlist,
          tag: `wishlist-${item.id}`,
        })
      } else if (item.owner_id === meId) {
        show({ message: 'Kept open for now.' })
      } else {
        show({ message: 'Fulfillment request cancelled.' })
      }
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    } finally {
      setBusy(false)
    }
  }

  async function deleteItem(item: WishlistItemRow) {
    if (item.owner_id !== meId) return
    setConfirmDeleteId(null)
    if (!canDeleteWishlistItem(item, meId, new Date())) {
      setNowMs(Date.now())
      show({
        message: item.got_it
          ? 'Completed wishes are permanent keepsakes.'
          : item.fulfill_requested_by
            ? 'Respond to the fulfillment request before deleting this wish.'
            : 'Secret wishes can only be deleted within 24 hours of adding.',
      })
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
        message: /completed wishlist/i.test(msg)
          ? 'Completed wishes are permanent keepsakes.'
          : /fulfillment request/i.test(msg)
            ? 'Respond to the fulfillment request before deleting this wish.'
            : /24 hours/i.test(msg)
              ? 'Secret wishes can only be deleted within 24 hours of adding.'
              : SAVE_PROBLEM,
      })
    }
  }

  function renderWishCard(item: WishlistItemRow) {
    const safeLink = safeHttpUrl(item.link)
    const isMine = item.owner_id === meId
    const canEdit = isMine && canEditWishlistItem(item, meId, nowDate)
    const canDelete = isMine && canDeleteWishlistItem(item, meId, nowDate)
    const pendingApproval = Boolean(item.revealed && !item.got_it && item.fulfill_requested_by)

    return (
      <article
        key={item.id}
        className="wishlist-item-card card flex flex-col gap-2"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {isMine ? (
                <span className={item.revealed ? 'quiz-badge-match' : 'day-of-us-stamp'}>
                  {item.revealed ? 'Revealed' : 'Private 🤫'}
                </span>
              ) : null}
              {item.got_it && (
                <span className="quiz-badge-match">
                  {isMine ? 'Fulfilled ✓ 🎁' : 'Wish fulfilled ✓ 🎁'}
                </span>
              )}
              {pendingApproval && (
                <span className="rounded-full bg-card2 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {isMine ? 'Approval needed ⏳' : 'Awaiting confirmation ⏳'}
                </span>
              )}
            </div>
            <h4 className="break-words text-sm font-semibold leading-snug text-ink sm:text-base">
              {item.title}
            </h4>
          </div>
          {safeLink && (
            <a
              href={safeLink}
              target="_blank"
              rel="noopener noreferrer"
              className="prose-link shrink-0 text-xs"
            >
              Link ↗
            </a>
          )}
        </div>

        {item.note && (
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs leading-relaxed text-ink-soft sm:text-sm">
            <LinkedText text={item.note} />
          </p>
        )}

        {isMine ? (
          <>
            {pendingApproval && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card2 px-3 py-2 text-xs"
              >
                <span className="font-semibold text-ink">
                  {otherName} marked this fulfilled 🎁
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    className="btn-primary !min-h-[34px] !px-3 text-xs"
                    onClick={() => {
                      setOpenDeckKey(null)
                      setConfirmFulfillApprove(item)
                    }}
                  >
                    Approve &amp; complete ✓
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="btn-soft !min-h-[34px] !px-2.5 text-xs"
                    onClick={() => void respondFulfill(item, false)}
                  >
                    Not yet
                  </button>
                </div>
              </div>
            )}

            {(!item.revealed || canEdit || canDelete) && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {!item.revealed && (
                  <button
                    type="button"
                    className="btn-primary !min-h-[36px] !px-3 text-xs"
                    onClick={() => {
                      setOpenDeckKey(null)
                      setConfirmReveal({ kind: 'single', item })
                    }}
                  >
                    Reveal
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    className="btn-soft !min-h-[36px] !px-3 text-xs"
                    onClick={() => openEdit(item)}
                  >
                    Edit
                  </button>
                )}
                {canDelete &&
                  (confirmDeleteId === item.id ? (
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Confirm delete ${item.title}`}>
                      <button
                        type="button"
                        className="btn-primary !min-h-[44px] !px-3 text-xs"
                        onClick={() => void deleteItem(item)}
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        className="btn-soft !min-h-[44px] !px-3 text-xs"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn-soft !min-h-[44px] !px-3 text-xs"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => setConfirmDeleteId(item.id)}
                    >
                      Delete
                    </button>
                  ))}
              </div>
            )}
          </>
        ) : item.got_it ? null : pendingApproval ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card2 px-3 py-2 text-xs"
          >
            <span className="text-ink-soft">
              Saving your spot until {otherName} confirms ✨
            </span>
            <button
              type="button"
              disabled={busy}
              className="btn-soft !min-h-[34px] !px-3 text-xs"
              onClick={() => void respondFulfill(item, false)}
            >
              Cancel request
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 pt-0.5">
            <button
              type="button"
              aria-pressed={claimedIds.has(item.id)}
              className={`btn-soft !min-h-[36px] !px-3 text-xs ${claimedIds.has(item.id) ? '!bg-paper-tint !text-primary' : ''}`}
              onClick={() => void toggleClaim(item)}
            >
              {claimedIds.has(item.id) ? "I'm on it 🤫 (secret)" : "I'm on it 🤫"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn-primary !min-h-[36px] !px-3.5 text-xs"
              onClick={() => {
                setOpenDeckKey(null)
                setConfirmFulfillRequest(item)
              }}
            >
              Mark as fulfilled 🎁
            </button>
          </div>
        )}
      </article>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <ModuleHeaderAction>
        <button type="button" className="btn-primary !min-h-[44px] !px-4 text-sm" onClick={openAdd}>
          + Add wish
        </button>
      </ModuleHeaderAction>
      <p className="px-1 text-sm text-ink-soft">
        Only you can see these, until you choose to show them.
      </p>

      {/* View switcher stays in its own steady row */}
      <div className="segmented-tray grid grid-cols-2 sm:inline-grid sm:self-start" role="group" aria-label="Wishlist view">
        <button
          type="button"
          aria-pressed={view === 'mine'}
          onClick={() => {
            setOpenDeckKey(null)
            setView('mine')
          }}
          className={`segmented-btn !px-4 text-xs sm:text-sm ${view === 'mine' ? 'segmented-btn-active' : ''}`}
        >
          My Wishlist ({myItems.length})
        </button>
        <button
          type="button"
          aria-pressed={view === 'for-me'}
          onClick={() => {
            setOpenDeckKey(null)
            setView('for-me')
          }}
          className={`segmented-btn !px-4 text-xs sm:text-sm ${view === 'for-me' ? 'segmented-btn-active' : ''}`}
        >
          Revealed for Me ({forMeItems.length})
        </button>
      </div>

      {/* Dedicated NotesTab-style collapsible Filter card */}
      <details
        className="card scroll-panel !px-4 !py-3"
        onToggle={(e) => {
          if (e.currentTarget.open) scrollPanelIntoView(e.currentTarget)
        }}
      >
        <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 font-heading text-base font-semibold">
          <span className="inline-flex items-center gap-2">
            <svg
              viewBox="0 0 20 20"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 5h14M6 10h8M9 15h2" />
            </svg>
            <span>Filters {activeFilterCount > 0 ? `(${activeFilterCount})` : ''}</span>
          </span>
          <span className="text-xs text-ink-soft">Tap to filter</span>
        </summary>

        <div className="mt-3 flex flex-col gap-3">
          {allViewGroups.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-ink">Occasion</span>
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
                      ? 'pill-tab !min-h-[44px] shrink-0 bg-primary text-on-primary shadow-soft text-xs'
                      : 'pill-tab !min-h-[44px] shrink-0 bg-card2 text-xs'
                  }
                >
                  All ({viewItems.length})
                </button>
                {allViewGroups.map((g) => {
                  const key = occKeyOf(g.occasion)
                  const active = selectedOccasion === key
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedOccasion(key)}
                      className={
                        active
                          ? 'pill-tab !min-h-[44px] shrink-0 bg-primary text-on-primary shadow-soft text-xs'
                          : 'pill-tab !min-h-[44px] shrink-0 bg-card2 text-xs'
                      }
                    >
                      {g.occasion ? `🎀 ${g.label}` : '✨ Anytime'} ({g.items.length})
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <label className="flex flex-col gap-1 text-sm font-semibold text-ink sm:max-w-xs">
            Status
            <select
              className="field select-cozy"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            >
              <option value="all">All statuses</option>
              {view === 'mine' && <option value="private">Private</option>}
              <option value="revealed">{view === 'mine' ? 'Revealed (open)' : 'Open'}</option>
              <option value="pending">{view === 'mine' ? 'Awaiting my approval' : 'Awaiting confirmation'}</option>
              <option value="fulfilled">Fulfilled</option>
            </select>
          </label>

          {activeFilterCount > 0 && (
            <button
              type="button"
              className="btn-soft self-start text-sm"
              onClick={() => {
                setSelectedOccasion('__all__')
                setStatusFilter('all')
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      </details>

      {/* Content area */}
      {viewItems.length === 0 ? (
        view === 'mine' ? (
          <EmptyState title="Your secret wishlist is empty">
            Tuck in gift ideas, books, or little experiences — {otherName} won&apos;t see them until you say so!
          </EmptyState>
        ) : (
          <EmptyState title="Nothing revealed yet">
            When {otherName} shares items from their wishlist, they&apos;ll appear right here!
          </EmptyState>
        )
      ) : filteredItems.length === 0 ? (
        <EmptyState title="No wishes match those filters">
          Try loosening or clearing your filters.
        </EmptyState>
      ) : selectedOccasion === '__all__' ? (
        <div className="grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 sm:gap-x-5">
          {visibleGroups.map((group) => {
            const key = occKeyOf(group.occasion)
            const hiddenCount = group.items.filter((i) => !i.revealed).length
            const pendingCount = group.items.filter((i) => !i.got_it && Boolean(i.fulfill_requested_by)).length
            const fulfilledCount = group.items.filter((i) => i.got_it).length
            return (
              <div key={key} className="flex min-w-0 flex-col">
                <div className="mb-1.5 flex items-center justify-between gap-1 px-1">
                  <span className="truncate font-heading text-xs font-semibold text-ink sm:text-sm">
                    {group.occasion ? `🎀 ${group.label}` : '✨ Anytime'}
                  </span>
                  <span className="shrink-0 rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-ink-soft">
                    {group.items.length}
                  </span>
                </div>
                <div className="adventure-deck-wrap" data-deck-count={group.items.length}>
                  {group.items.length >= 3 && (
                    <span aria-hidden="true" className="adventure-deck-layer adventure-deck-layer-2" />
                  )}
                  {group.items.length >= 2 && (
                    <span aria-hidden="true" className="adventure-deck-layer adventure-deck-layer-1" />
                  )}
                  <button
                    type="button"
                    onClick={() => setOpenDeckKey(key)}
                    aria-label={`Open ${group.label} wishes (${group.items.length})`}
                    className="adventure-deck-front wishlist-deck-card card flex w-full flex-col justify-between gap-2 !p-3 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-ink-soft">
                        {group.items.length} {group.items.length === 1 ? 'wish' : 'wishes'}
                      </span>
                      {view === 'mine' && hiddenCount > 0 && (
                        <span className="rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-ink-soft" title="Private">
                          🤫 {hiddenCount}
                        </span>
                      )}
                      {pendingCount > 0 && (
                        <span className="rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-primary" title="Awaiting approval">
                          ⏳ {pendingCount}
                        </span>
                      )}
                      {fulfilledCount > 0 && (
                        <span className="rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-ink-soft" title="Fulfilled">
                          ✓ {fulfilledCount}
                        </span>
                      )}
                    </div>
                    {view === 'for-me' && group.items.some((i) => !i.got_it) && (
                      <span className="wishlist-unwrap-ribbon">
                        ✨ New surprise unwrapped!
                      </span>
                    )}
                    <p className="line-clamp-2 break-words text-xs font-semibold leading-snug text-ink sm:text-sm">
                      {group.items[0].title}
                    </p>
                    <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary">
                      <span>Tap to open</span>
                      <ChevronRightIcon className="h-3.5 w-3.5 shrink-0" />
                    </span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleGroups.map((group) => {
            const hiddenCount = group.items.filter((i) => !i.revealed).length
            return (
              <section key={group.label} className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-heading text-base font-semibold sm:text-lg">
                    {group.occasion ? `🎀 ${group.label}` : '✨ Anytime'}
                  </h3>
                  {view === 'mine' && group.occasion && hiddenCount > 0 && (
                    <button
                      type="button"
                      className="btn-soft !min-h-[38px] !px-3.5 text-xs"
                      onClick={() => setConfirmReveal({ kind: 'occasion', label: group.label, items: group.items })}
                    >
                      Reveal all for {group.label}
                    </button>
                  )}
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {group.items.map(renderWishCard)}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {/* Occasion Deck Popup Window */}
      <Sheet
        open={Boolean(activeDeck)}
        onClose={() => setOpenDeckKey(null)}
        title={activeDeck ? (activeDeck.occasion ? `🎀 ${activeDeck.label}` : '✨ Anytime') : 'Wishes'}
        autoFocusField={false}
      >
        {activeDeck && (() => {
          const hiddenCount = activeDeck.items.filter((i) => !i.revealed).length
          return (
            <div className="flex flex-col gap-3">
              {view === 'mine' && activeDeck.occasion && hiddenCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card2 px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-ink-soft">
                    🤫 {hiddenCount} private {hiddenCount === 1 ? 'wish' : 'wishes'}
                  </span>
                  <button
                    type="button"
                    className="btn-primary !min-h-[36px] !px-3 text-xs"
                    onClick={() => {
                      const target = activeDeck
                      setOpenDeckKey(null)
                      setConfirmReveal({ kind: 'occasion', label: target.label, items: target.items })
                    }}
                  >
                    Reveal all for {activeDeck.label}
                  </button>
                </div>
              )}
              <div className="flex flex-col gap-2.5">
                {activeDeck.items.map(renderWishCard)}
              </div>
            </div>
          )
        })()}
      </Sheet>

      {/* Add / Edit Wish Sheet */}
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

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">Price hint (optional)</span>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {(['1', '2', '3'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={priceHint === level}
                  onClick={() => setPriceHint((cur) => (cur === level ? '' : level))}
                  className={`pill !min-h-[40px] !px-3 text-xs font-semibold ${priceHint === level ? 'pill-active' : ''}`}
                >
                  {'💗'.repeat(Number(level))}
                </button>
              ))}
            </div>
          </div>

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

      {/* Irreversible Reveal Confirmation Sheet */}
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

      {/* Partner Fulfillment Request Confirmation Sheet */}
      <Sheet
        open={Boolean(confirmFulfillRequest)}
        onClose={() => {
          if (!busy) setConfirmFulfillRequest(null)
        }}
        title="Mark this wish as fulfilled?"
        autoFocusField={false}
      >
        {confirmFulfillRequest && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-ink-soft">
              {otherName} will be asked to approve marking{' '}
              <strong className="text-ink">&ldquo;{confirmFulfillRequest.title}&rdquo;</strong> as fulfilled. Once
              approved, it&apos;s permanently completed and can&apos;t be undone.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn-soft"
                disabled={busy}
                onClick={() => setConfirmFulfillRequest(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void submitFulfillRequest()}
              >
                {busy ? 'Sending…' : 'Send for approval 🎁'}
              </button>
            </div>
          </div>
        )}
      </Sheet>

      {/* Owner Approve Fulfillment Irreversible Confirmation Sheet */}
      <Sheet
        open={Boolean(confirmFulfillApprove)}
        onClose={() => {
          if (!busy) setConfirmFulfillApprove(null)
        }}
        title="Complete this wish?"
        autoFocusField={false}
      >
        {confirmFulfillApprove && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-ink-soft">
              Once you approve{' '}
              <strong className="text-ink">&ldquo;{confirmFulfillApprove.title}&rdquo;</strong> as fulfilled, it
              will be permanently completed and can&apos;t be changed back.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn-soft"
                disabled={busy}
                onClick={() => setConfirmFulfillApprove(null)}
              >
                Not yet
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void respondFulfill(confirmFulfillApprove, true)}
              >
                {busy ? 'Completing…' : 'Yes, mark fulfilled ✓'}
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}
