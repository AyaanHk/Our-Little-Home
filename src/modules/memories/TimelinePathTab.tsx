import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { ChevronDownIcon, PhotoUploadIcon } from '../../components/CuteIcons'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { ImageError, compressImage, imageExtensionFor, isPhotoFile } from '../../lib/image'
import {
  TIMELINE_EMOJIS,
  buildAnniversaries,
  canDeleteTimelineEvent,
  canEditTimelineEvent,
  nextUpcomingAnniversary,
  type AnniversaryMilestone,
  type TimelineEventRow,
} from '../../lib/memories'
import {
  cancelMemoryHardDelete,
  hardDeleteTimelineEvent,
  scheduleMemoryHardDelete,
  sweepExpiredSoftDeletedMemories,
} from '../../lib/memoryCleanup'
import { preferredName } from '../../lib/names'
import { dismissLocalNotification, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { dayOfUsForDate, formatShortDate, todayIn } from '../../lib/time'
import { DraftRestoredBanner } from '../../components/DraftRestoredBanner'
import { ReactionBar } from '../../components/ReactionBar'
import { fetchReactionsForTargets, type ReactionRow } from '../../lib/reactions'
import { useDraft } from '../../lib/useDraft'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const PAGE_SIZE = 30
const TIMELINE_COLUMNS = 'id, created_at, created_by, title, event_date, emoji, description, photo_path, deleted_at, other_side'

type MergedEntry =
  | (TimelineEventRow & { isAnniversary?: false })
  | AnniversaryMilestone

export function TimelinePathTab() {
  const { profile, other, settings } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'
  const todayStr = todayIn(timeZone)

  const [yearFilter, setYearFilter] = useState<string>('all')
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const [otherSideEditingId, setOtherSideEditingId] = useState<string | null>(null)
  const [otherSideText, setOtherSideText] = useState('')
  const [olderRows, setOlderRows] = useState<TimelineEventRow[]>([])
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [reactionsMap, setReactionsMap] = useState<Map<string, ReactionRow[]>>(new Map())
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<TimelineEventRow | null>(null)
  const [title, setTitle] = useState('')
  const [eventDate, setEventDate] = useState(todayStr)
  const [emoji, setEmoji] = useState<string>(() => TIMELINE_EMOJIS[0] ?? '✨')
  const [description, setDescription, clearDescDraft, descRestoredAt] = useDraft('timeline-desc', '')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (!meId) return
    void sweepExpiredSoftDeletedMemories(meId)
  }, [meId])

  const loaded = useLoad<{ rows: TimelineEventRow[]; hasMore: boolean }>(
    async () => {
      if (!meId) return { rows: [], hasMore: false }
      const { data, error } = await supabase
        .from('timeline_events')
        .select(TIMELINE_COLUMNS)
        .is('deleted_at', null)
        .order('event_date', { ascending: false })
        .limit(PAGE_SIZE + 1)
      if (error) throw error
      const list = (data ?? []) as TimelineEventRow[]
      return { rows: list.slice(0, PAGE_SIZE), hasMore: list.length > PAGE_SIZE }
    },
    `timeline|${meId}`,
  )

  useRealtimeTables(['timeline_events', 'reactions'], () => {
    void loaded.reload()
  })

  const latestRowsKey = (loaded.data?.rows ?? []).map((r) => r.id).join(',')
  useEffect(() => {
    const ids = latestRowsKey ? latestRowsKey.split(',') : []
    if (ids.length === 0) return
    void fetchReactionsForTargets('timeline_events', ids).then((map) => setReactionsMap(map))
  }, [latestRowsKey])

  const anniversaries = useMemo(
    () => buildAnniversaries(settings?.start_date, todayStr),
    [settings?.start_date, todayStr],
  )

  const nextStar = useMemo(
    () => nextUpcomingAnniversary(settings?.start_date, todayStr),
    [settings?.start_date, todayStr],
  )

  const mergedEntries = useMemo<MergedEntry[]>(() => {
    const latest = loaded.data?.rows ?? []
    const seen = new Set(latest.map((r) => r.id))
    const list: MergedEntry[] = [...latest, ...olderRows.filter((r) => !seen.has(r.id)), ...anniversaries]
    return list.sort((a, b) => b.event_date.localeCompare(a.event_date))
  }, [loaded.data?.rows, olderRows, anniversaries])

  const hasMore = hasMoreOlder ?? Boolean(loaded.data?.hasMore)

  async function loadMore() {
    if (loadingMore || !hasMore) return
    const latest = loaded.data?.rows ?? []
    const seen = new Set(latest.map((r) => r.id))
    const allUserRows = [...latest, ...olderRows.filter((r) => !seen.has(r.id))].sort((a, b) =>
      b.event_date.localeCompare(a.event_date),
    )
    const last = allUserRows[allUserRows.length - 1]
    setLoadingMore(true)
    let q = supabase
      .from('timeline_events')
      .select(TIMELINE_COLUMNS)
      .is('deleted_at', null)
      .order('event_date', { ascending: false })
      .limit(PAGE_SIZE + 1)
    if (last) q = q.lt('event_date', last.event_date)
    const { data, error } = await q
    setLoadingMore(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const batch = (data ?? []) as TimelineEventRow[]
    setOlderRows((prev) => [...prev, ...batch.slice(0, PAGE_SIZE)])
    setHasMoreOlder(batch.length > PAGE_SIZE)
  }

  const years = useMemo(() => {
    const set = new Set<string>()
    for (const entry of mergedEntries) {
      const yr = entry.event_date.slice(0, 4)
      if (/^\d{4}$/.test(yr)) set.add(yr)
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a))
  }, [mergedEntries])

  const visibleEntries = yearFilter === 'all'
    ? mergedEntries
    : mergedEntries.filter((e) => e.event_date.startsWith(yearFilter))

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const nowDate = new Date(nowTick)
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const handleReactionChange = (targetId: string, updated: ReactionRow | null, userId: string) => {
    setReactionsMap((prev) => {
      const next = new Map(prev)
      const list = (next.get(targetId) ?? []).filter((r) => r.user_id !== userId)
      if (updated) list.push(updated)
      next.set(targetId, list)
      return next
    })
  }

  async function saveOtherSide(entry: TimelineEventRow) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase
      .from('timeline_events')
      .update({ other_side: otherSideText.trim() || null })
      .eq('id', entry.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setOtherSideEditingId(null)
    setOtherSideText('')
    show({ message: 'Saved your side of the story 💗' })
    await loaded.reload()
  }

  function openAdd() {
    setEditing(null)
    setTitle('')
    setEventDate(todayStr)
    setEmoji(TIMELINE_EMOJIS[0] ?? '✨')
    clearDescDraft()
    setPhotoFile(null)
    setRemoveExistingPhoto(false)
    setFormError('')
    setSheetOpen(true)
  }

  function openEdit(row: TimelineEventRow) {
    if (row.created_by !== meId) {
      show({ message: 'Only the person who added this milestone can edit it.' })
      return
    }
    if (!canEditTimelineEvent(row, new Date())) {
      show({ message: 'Milestones can only be edited within 24 hours of adding.' })
      return
    }
    setEditing(row)
    setTitle(row.title)
    setEventDate(row.event_date)
    setEmoji(row.emoji || TIMELINE_EMOJIS[0] || '✨')
    setDescription(row.description || '')
    setPhotoFile(null)
    setRemoveExistingPhoto(false)
    setFormError('')
    setSheetOpen(true)
  }

  function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setFormError('')
    if (!file) {
      setPhotoFile(null)
      return
    }
    if (!isPhotoFile(file)) {
      setFormError('Please pick a photo file.')
      return
    }
    setPhotoFile(file)
    setRemoveExistingPhoto(false)
  }

  async function saveMilestone(e: FormEvent) {
    e.preventDefault()
    if (!profile || busy) return
    const trimmedTitle = title.trim()
    const trimmedDesc = description.trim()
    if (!trimmedTitle) {
      setFormError('Give this milestone a short title.')
      return
    }
    if (trimmedTitle.length > 80) {
      setFormError('Please keep the title under 80 characters.')
      return
    }
    if (trimmedDesc.length > 1000) {
      setFormError('Please keep the story under 1,000 characters.')
      return
    }
    if (!eventDate) {
      setFormError('Pick a date for this milestone.')
      return
    }

    if (editing && editing.created_by !== meId) {
      setFormError('Only the person who added this milestone can edit it.')
      return
    }
    if (editing && !canEditTimelineEvent(editing, new Date())) {
      setFormError('Milestones can only be edited within 24 hours of adding.')
      return
    }

    setBusy(true)
    setFormError('')
    let uploadedPhotoPath: string | null = null

    try {
      if (photoFile) {
        const compressed = await compressImage(photoFile)
        const ext = imageExtensionFor(compressed)
        const path = `timeline/${profile.id}/${makeUuid()}.${ext}`
        const { error: upErr } = await supabase.storage.from('memories').upload(path, compressed, {
          contentType: compressed.type || 'image/webp',
          upsert: false,
        })
        if (upErr) throw upErr
        uploadedPhotoPath = path
      }

      if (editing) {
        const oldPhotoPath = editing.photo_path
        const shouldClearPhoto = removeExistingPhoto && !uploadedPhotoPath
        const patch: Record<string, unknown> = {
          title: trimmedTitle,
          event_date: eventDate,
          emoji: emoji || null,
          description: trimmedDesc || null,
        }
        if (uploadedPhotoPath) patch.photo_path = uploadedPhotoPath
        else if (shouldClearPhoto) patch.photo_path = null
        const { error: updErr } = await supabase
          .from('timeline_events')
          .update(patch)
          .eq('id', editing.id)
        if (updErr) throw updErr
        // Best-effort cleanup of replaced or removed milestone photo after DB update succeeds (S12).
        if (oldPhotoPath && (uploadedPhotoPath || shouldClearPhoto) && oldPhotoPath !== uploadedPhotoPath) {
          void supabase.storage.from('memories').remove([oldPhotoPath]).catch(() => undefined)
        }
        show({ message: 'Milestone updated ✨' })
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('timeline_events')
          .insert({
            title: trimmedTitle,
            event_date: eventDate,
            emoji: emoji || null,
            description: trimmedDesc || null,
            photo_path: uploadedPhotoPath,
          })
          .select('id')
          .single()
        if (insErr) throw insErr
        softHaptic()
        show({ message: 'Added to our timeline ✨' })

        const createdId = (inserted as { id?: string } | null)?.id
        if (createdId && other) {
          void sendPushNotice({
            type: 'timeline',
            tag: `timeline-${createdId}`,
            title: `${emoji || '✨'} ${myName} added a milestone`,
            body: trimmedTitle,
            url: PATHS.timeline,
          })
        }
      }

      setSheetOpen(false)
      setPhotoFile(null)
      setRemoveExistingPhoto(false)
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      if (uploadedPhotoPath) {
        await supabase.storage.from('memories').remove([uploadedPhotoPath]).catch(() => undefined)
      }
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function softDeleteMilestone(row: TimelineEventRow) {
    if (busy) return
    if (!canDeleteTimelineEvent(row, meId, new Date())) {
      show({ message: 'Milestones can only be deleted within 2 days of adding.' })
      return
    }
    setBusy(true)
    const { error } = await supabase
      .from('timeline_events')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', row.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }

    void dismissLocalNotification(`timeline-${row.id}`)
    scheduleMemoryHardDelete(
      'timeline',
      row.id,
      async () => {
        await hardDeleteTimelineEvent(row.id, row.photo_path)
        await Promise.all([loaded.reload(), refresh()])
      },
      10_500,
      row.photo_path,
    )

    show({
      message: 'Milestone removed',
      actionLabel: 'Undo',
      durationMs: 10_000,
      onAction: () => {
        cancelMemoryHardDelete('timeline', row.id)
        void (async () => {
          const { data: restored, error: undoErr } = await supabase
            .from('timeline_events')
            .update({ deleted_at: null })
            .eq('id', row.id)
            .select('id')
          if (undoErr) {
            show({ message: SAVE_PROBLEM })
            return
          }
          if (!restored || restored.length === 0) {
            show({ message: 'That milestone was already permanently removed.' })
            await Promise.all([loaded.reload(), refresh()])
            return
          }
          show({ message: 'Milestone restored ✨' })
          await Promise.all([loaded.reload(), refresh()])
        })()
      },
    })

    await Promise.all([loaded.reload(), refresh()])
  }

  return (
    <div className="flex flex-col gap-5">
      <ModuleHeaderAction>
        <button type="button" className="btn-primary min-h-[44px] !px-4 text-sm" onClick={openAdd}>
          Add milestone
        </button>
      </ModuleHeaderAction>
      <p className="px-1 text-sm text-ink-soft">
        Our milestones, tiny moments, and auto-appearing anniversaries.
      </p>

      {years.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter milestones by year">
          <button
            type="button"
            aria-pressed={yearFilter === 'all'}
            onClick={() => setYearFilter('all')}
            className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${
              yearFilter === 'all' ? 'bg-primary text-on-primary shadow-soft' : 'bg-card text-ink'
            }`}
          >
            All years
          </button>
          {years.map((yr) => (
            <button
              key={yr}
              type="button"
              aria-pressed={yearFilter === yr}
              onClick={() => setYearFilter(yr)}
              className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${
                yearFilter === yr ? 'bg-primary text-on-primary shadow-soft' : 'bg-card text-ink'
              }`}
            >
              {yr}
            </button>
          ))}
        </div>
      )}

      {visibleEntries.length === 0 && !nextStar && !loaded.loading && (
        <EmptyState title="No milestones on the path yet">
          Add your first chat, favorite trip, or any tiny moment worth remembering.
        </EmptyState>
      )}

      {(visibleEntries.length > 0 || (nextStar && yearFilter === 'all')) && (
        <div className="timeline-constellation flex flex-col gap-4 py-2">
          <div className="timeline-spine" aria-hidden="true" />
          {nextStar && yearFilter === 'all' && (
            <div className="relative timeline-item-left" data-testid="timeline-next-star">
              <span className="timeline-node timeline-node-future" aria-hidden="true" />
              <div className="timeline-next-star rounded-card px-5 py-3.5 text-sm">
                <p className="font-heading font-semibold text-ink">
                  ✦ {nextStar.title}, {nextStar.sleepsLeft} {nextStar.sleepsLeft === 1 ? 'sleep' : 'sleeps'} to go 💖
                </p>
                <p className="text-xs text-ink-soft">
                  {formatShortDate(nextStar.event_date)} {nextStar.event_date.slice(0, 4)}
                </p>
              </div>
            </div>
          )}
          {visibleEntries.map((entry, idx) => {
            const sideClass = idx % 2 === 0 ? 'timeline-item-left' : 'timeline-item-right'
            const isAnniv = entry.isAnniversary === true
            const userEntry = isAnniv ? null : entry
            const isExpanded = Boolean(expandedIds[entry.id])
            const mine = Boolean(userEntry && userEntry.created_by === meId)
            const canEdit = Boolean(userEntry && mine && canEditTimelineEvent(userEntry, nowDate))
            const canDelete = Boolean(userEntry && canDeleteTimelineEvent(userEntry, meId, nowDate))
            const dayNum = dayOfUsForDate(settings?.start_date, entry.event_date)
            return (
              <div key={entry.id} className={`relative ${sideClass}`}>
                <span className="timeline-node" aria-hidden="true" />
                <article
                  className={`card flex flex-col gap-0 !p-0 overflow-hidden ${isAnniv ? 'timeline-anniversary' : ''}`}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleExpanded(entry.id)}
                    className="flex min-h-[56px] w-full flex-col gap-1.5 px-5 py-4 text-left transition-colors hover:bg-card2"
                  >
                    <div className="flex w-full items-center justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bg text-xl"
                        >
                          {entry.emoji || '✨'}
                        </span>
                        <h3 className="min-w-0 break-words font-heading text-lg font-semibold leading-snug text-ink">
                          {entry.title}
                        </h3>
                      </div>
                      {isAnniv && (
                        <span className="chip shrink-0 text-xs font-semibold text-primary">
                          Anniversary ✨
                        </span>
                      )}
                    </div>
                    <div className="flex w-full items-center justify-end">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft">
                        <span>{isExpanded ? 'Tap to collapse' : 'Tap to expand'}</span>
                        <ChevronDownIcon
                          className={`h-3.5 w-3.5 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                        />
                      </span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="flex flex-col gap-3 border-t border-line px-5 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">
                            {formatShortDate(entry.event_date)} {entry.event_date.slice(0, 4)}
                          </span>
                          {dayNum !== null && (
                            <span className="day-of-us-stamp">
                              Day {dayNum} of us
                            </span>
                          )}
                        </div>
                        {!isAnniv && (
                          <span>{mine ? 'Added by you' : `Added by ${otherName}`}</span>
                        )}
                      </div>

                      {entry.description && (
                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-soft">
                          <LinkedText text={entry.description} />
                        </p>
                      )}

                      {userEntry && userEntry.photo_path && (
                        <SignedImage
                          bucket="memories"
                          path={userEntry.photo_path}
                          alt={userEntry.title}
                          fit="contain"
                          expandable
                          downloadName={`timeline-${userEntry.event_date}.webp`}
                        />
                      )}

                      {userEntry && userEntry.other_side && otherSideEditingId !== userEntry.id && (
                        <div className="rounded-xl bg-paper-tint px-3 py-2 text-sm">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                            {mine ? `${otherName}'s side of it` : 'Your side of it'}
                          </p>
                          <p className="mt-0.5 font-hand text-lg text-ink">{userEntry.other_side}</p>
                        </div>
                      )}

                      {userEntry && !mine && otherSideEditingId === userEntry.id && (
                        <div className="flex flex-col gap-2">
                          <textarea
                            maxLength={600}
                            value={otherSideText}
                            onChange={(e) => setOtherSideText(e.target.value)}
                            placeholder="Write your side of this memory…"
                            className="field min-h-[70px] font-hand text-lg"
                          />
                          <div className="flex gap-2">
                            <button type="button" disabled={busy} onClick={() => void saveOtherSide(userEntry)} className="btn-primary !min-h-[36px] !px-3 text-xs">
                              Save
                            </button>
                            <button type="button" onClick={() => setOtherSideEditingId(null)} className="btn-soft !min-h-[36px] !px-3 text-xs">
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {userEntry && (
                        <ReactionBar
                          targetTable="timeline_events"
                          targetId={userEntry.id}
                          reactions={reactionsMap.get(userEntry.id) ?? []}
                          onChange={handleReactionChange}
                        />
                      )}

                      {userEntry && !mine && otherSideEditingId !== userEntry.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setOtherSideEditingId(userEntry.id)
                            setOtherSideText(userEntry.other_side ?? '')
                          }}
                          className="btn-soft w-fit !min-h-[36px] !px-3 text-xs"
                        >
                          {userEntry.other_side ? 'Edit my side' : 'My side of it…'}
                        </button>
                      )}

                      {userEntry && (canEdit || canDelete) && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {canEdit && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openEdit(userEntry)}
                              className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                            >
                              Edit
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void softDeleteMilestone(userEntry)}
                              className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              </div>
            )
          })}
        </div>
      )}

      {hasMore && yearFilter === 'all' && (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void loadMore()}
          className="btn-soft self-center text-sm"
        >
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}

      <Sheet
        open={sheetOpen}
        onClose={() => {
          if (!busy) setSheetOpen(false)
        }}
        title={editing ? 'Edit milestone' : 'Add a milestone'}
        autoFocusField={false}
      >
        <form onSubmit={(e) => void saveMilestone(e)} className="flex flex-col gap-4" data-typing-box="true">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Title
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="First rainy walk, first call..."
              className="field min-h-[44px] text-base"
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">Date</span>
            <CozyDatePicker
              value={eventDate}
              allowPast
              today={todayStr}
              placeholder="📅 Pick milestone date"
              clearable={false}
              onChange={setEventDate}
            />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-ink">Little icon</legend>
            <div className="grid grid-cols-6 gap-1.5 rounded-2xl bg-bg p-2 sm:grid-cols-8">
              {TIMELINE_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  aria-label={`Choose ${em}`}
                  aria-pressed={emoji === em}
                  onClick={() => setEmoji(em)}
                  className={`flex h-10 w-10 items-center justify-center rounded-full text-xl transition-transform active:scale-95 ${
                    emoji === em ? 'bg-primary text-on-primary shadow-soft ring-2 ring-primary' : 'bg-card text-ink'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
          </fieldset>

          <DraftRestoredBanner
            restoredAt={editing ? null : descRestoredAt}
            onStartFresh={clearDescDraft}
          />
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Story (optional)
            <textarea
              rows={3}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write a few lines about this day…"
              className="field resize-y text-base"
            />
          </label>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink">Photo (optional)</span>
            <label htmlFor="timeline-photo" className="file-drop-pill text-sm font-semibold text-ink">
              <PhotoUploadIcon className="h-5 w-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                {photoFile ? photoFile.name : 'Choose a milestone photo'}
              </span>
              <input
                id="timeline-photo"
                type="file"
                accept="image/*,.heic,.heif"
                onChange={onPickPhoto}
                className="sr-only"
              />
            </label>
            {editing?.photo_path && !photoFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-bg px-3.5 py-2 text-xs text-ink-soft">
                <span>{removeExistingPhoto ? 'Current photo will be removed on save.' : 'This milestone currently has a photo attached.'}</span>
                <button
                  type="button"
                  onClick={() => setRemoveExistingPhoto((prev) => !prev)}
                  className="btn-soft !min-h-[44px] !px-3 text-xs"
                >
                  {removeExistingPhoto ? 'Keep photo' : 'Remove photo'}
                </button>
              </div>
            )}
          </div>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" disabled={busy} className="btn-primary min-h-[44px]">
              {busy ? 'Tucking it in…' : editing ? 'Save changes' : 'Add milestone ✨'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setSheetOpen(false)}
              className="btn-soft min-h-[44px]"
            >
              Cancel
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
