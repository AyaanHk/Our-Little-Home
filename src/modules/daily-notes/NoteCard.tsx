import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import { Avatar } from '../../components/Avatar'
import { LinkedText } from '../../components/LinkedText'
import { CloseIcon } from '../../components/CuteIcons'
import { ReactionBar } from '../../components/ReactionBar'
import { SignedImage, type ImageDimensions } from '../../components/SignedImage'
import type { ReactionRow } from '../../lib/reactions'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { hardDeleteNoteRow } from '../../lib/noteCleanup'
import { formatPushTitle, sendPushNotice, sendPushTakenBack } from '../../lib/notifications'
import {
  NOTE_DELETE_WINDOW_MS,
  NOTE_EDIT_WINDOW_MS,
  STATUS_LABEL,
  STATUS_ORDER,
  TAG_LABEL,
  canDeleteNote,
  canEditNote,
  cancelNoteHardDelete,
  scheduleNoteHardDelete,
  type Note,
  type WishStatus,
} from '../../lib/notes'
import { PATHS } from '../../lib/paths'
import { selfieFilename } from '../../lib/saveToPhone'
import { lockBodyScroll } from '../../lib/scrollLock'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { NoteComposer } from './NoteComposer'

type ConfirmMode = 'author-resolve' | 'author-approve' | 'other-request' | 'other-cancel'

interface NoteCardProps {
  note: Note
  onChanged: (restoredId?: string) => void
  onDeleted?: () => void
  imageFit?: 'contain' | 'natural'
  onImageLoad?: (dims: ImageDimensions) => void
  onOpenFull?: () => void
  reactions?: readonly ReactionRow[]
  onReactionChange?: (targetId: string, updated: ReactionRow | null, userId: string) => void
}

function noteDownloadName(note: Note, authorLabel: string): string {
  const day = note.created_at.slice(0, 10) || 'note'
  const lower = note.photo_path?.toLowerCase() ?? ''
  const mime = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
      ? 'image/jpeg'
      : 'image/webp'
  return selfieFilename(day, authorLabel, mime)
}

export function NoteCard({
  note,
  onChanged,
  onDeleted,
  imageFit,
  onImageLoad,
  onOpenFull,
  reactions,
  onReactionChange,
}: NoteCardProps) {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmMode, setConfirmMode] = useState<ConfirmMode | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const confirmRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  busyRef.current = busy

  const mine = Boolean(profile && note.author_id === profile.id)

  useEffect(() => {
    if (!confirmMode) return
    const previous = document.activeElement as HTMLElement | null
    const unlockScroll = lockBodyScroll()
    confirmRef.current?.querySelector<HTMLElement>('button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        if (!busyRef.current) setConfirmMode(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      unlockScroll()
      previous?.focus()
    }
  }, [confirmMode])

  useEffect(() => {
    if (!mine || note.is_draft || note.deleted_at) return
    const createdMs = Date.parse(note.created_at)
    if (!Number.isFinite(createdMs)) return
    const editUntil = createdMs + NOTE_EDIT_WINDOW_MS
    const deleteUntil = createdMs + NOTE_DELETE_WINDOW_MS
    const nextCutoff = nowMs <= editUntil ? editUntil : nowMs <= deleteUntil ? deleteUntil : null
    if (nextCutoff === null) return
    const delay = nextCutoff - nowMs + 50
    if (delay > 24 * 60 * 60 * 1000) return
    const timer = window.setTimeout(() => setNowMs(Date.now()), Math.max(50, delay))
    return () => window.clearTimeout(timer)
  }, [mine, note.created_at, note.deleted_at, note.is_draft, nowMs])

  if (!profile) return null

  const now = new Date(nowMs)
  const canEdit = mine && canEditNote(note, now)
  const canDelete = mine && canDeleteNote(note, now)
  const canShareDraft = mine && note.kind === 'wish' && note.is_draft
  const myName = preferredName(profile)
  const authorName = mine ? 'You' : preferredName(other, 'Someone')
  const authorRole: 'a' | 'b' = mine ? profile.role : (other?.role ?? (profile.role === 'a' ? 'b' : 'a'))

  if (editing) {
    return (
      <NoteComposer
        editing={note}
        onDone={() => {
          setEditing(false)
          onChanged()
        }}
        onCancel={() => setEditing(false)}
      />
    )
  }

  const isResolved = note.kind === 'wish' && note.status === 'resolved'
  const hasLongBody = note.body.length > 260 || note.body.split('\n').length > 5
  const isPreview = Boolean(onOpenFull && (hasLongBody || note.photo_path))
  const pendingResolve = Boolean(note.kind === 'wish' && !note.is_draft && !isResolved && note.resolve_requested_by)
  const iRequestedResolve = Boolean(pendingResolve && note.resolve_requested_by === profile.id)
  const awaitingMyApproval = Boolean(pendingResolve && mine)
  const otherLabel = preferredName(other, 'The other person')

  const previewExtras = isPreview ? (
    <>
      {note.photo_path && (
        <span
          className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-line bg-bg px-2.5 text-xs font-semibold text-ink-soft"
          aria-label="Photo attached"
        >
          <span aria-hidden="true">📎</span>
          <span>Photo</span>
        </span>
      )}
      <button
        type="button"
        onClick={() => onOpenFull?.()}
        className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-card2"
      >
        Read full note ↗
      </button>
    </>
  ) : null

  async function setStatus(status: WishStatus) {
    if (busy || note.status === status || isResolved) return
    setBusy(true)
    const { error } = await supabase.rpc('set_wish_status', { p_note: note.id, p_status: status })
    setBusy(false)
    setConfirmMode(null)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    if (status === 'resolved') show({ message: 'Wish resolved ✓' })
    onChanged()
  }

  async function requestResolve() {
    if (busy || isResolved || mine) return
    setBusy(true)
    const { error } = await supabase.rpc('request_wish_resolve', { p_note: note.id })
    setBusy(false)
    setConfirmMode(null)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: `Sent to ${authorName} for approval ✨` })
    onChanged()
  }

  async function respondResolve(approve: boolean) {
    if (busy || isResolved) return
    setBusy(true)
    const { error } = await supabase.rpc('respond_wish_resolve', { p_note: note.id, p_approve: approve })
    setBusy(false)
    setConfirmMode(null)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    if (approve) show({ message: 'Wish resolved ✓' })
    else if (iRequestedResolve) show({ message: 'Resolve request cancelled' })
    else show({ message: 'Kept open for now 🌱' })
    onChanged()
  }

  function handleStatusClick(status: WishStatus) {
    if (busy || isResolved) return
    if (status === 'resolved') {
      if (mine) {
        setConfirmMode(awaitingMyApproval ? 'author-approve' : 'author-resolve')
      } else {
        setConfirmMode(iRequestedResolve ? 'other-cancel' : 'other-request')
      }
      return
    }
    void setStatus(status)
  }

  async function shareDraft() {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.from('notes').update({ is_draft: false }).eq('id', note.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: 'Shared 🌱' })
    void sendPushNotice({
      type: 'notes',
      tag: `note-${note.id}`,
      title: formatPushTitle('wish', myName),
      body: 'Open Daily Notes to read it together.',
      url: PATHS.addNote,
    })
    onChanged()
  }

  async function softDelete() {
    if (busy) return
    if (!canDeleteNote(note)) {
      setNowMs(Date.now())
      show({ message: 'Notes can only be deleted within 2 days of sending.' })
      return
    }
    setBusy(true)
    const { error } = await supabase.from('notes').update({ deleted_at: new Date().toISOString() }).eq('id', note.id)
    setBusy(false)
    if (error) {
      const msg = /2 days/i.test(error.message ?? '') ? 'Notes can only be deleted within 2 days of sending.' : SAVE_PROBLEM
      show({ message: msg })
      return
    }
    if (!note.is_draft) {
      void sendPushTakenBack({
        type: 'notes',
        tag: `note-${note.id}`,
        body: 'A note was deleted',
        url: PATHS.addNote,
      })
    }
    const photoPath = note.photo_path
    scheduleNoteHardDelete(
      note.id,
      async () => {
        await hardDeleteNoteRow(note.id, photoPath)
      },
      10_500,
      photoPath,
    )
    onDeleted?.()
    onChanged()
    show({
      message: 'Note deleted',
      actionLabel: 'Undo',
      durationMs: 10_000,
      onAction: () => {
        cancelNoteHardDelete(note.id)
        void (async () => {
          const { error: undoErr } = await supabase.from('notes').update({ deleted_at: null }).eq('id', note.id)
          if (undoErr) show({ message: SAVE_PROBLEM })
          else onChanged(note.id)
        })()
      },
    })
  }

  return (
    <article className="card flex min-w-0 flex-col gap-3 overflow-hidden">
      <header className="flex flex-wrap items-center gap-2">
        <Avatar
          name={mine ? myName : authorName}
          role={authorRole}
          avatar={mine ? profile.avatar : other?.avatar}
          size={32}
        />
        <div className="flex flex-col">
          <span className="font-heading text-sm font-semibold text-ink">{authorName}</span>
          <time dateTime={note.created_at} className="text-xs text-ink-soft">
            {whenLabel(note.created_at, profile.timezone)}
          </time>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
            {note.kind === 'sweet' ? '💗 sweet' : '🌱 wish'}
          </span>
          {note.kind === 'wish' && note.tag && (
            <span className="rounded-full border border-line bg-bg px-3 py-1 text-xs font-semibold text-ink-soft">
              {TAG_LABEL[note.tag]}
            </span>
          )}
          {note.kind === 'wish' && note.is_draft && (
            <span className="rounded-full border border-dashed border-line bg-bg px-3 py-1 text-xs font-semibold text-ink-soft">
              draft, only you can see this
            </span>
          )}
          {note.kind === 'wish' && !note.is_draft && note.status === 'resolved' && (
            <span
              key={note.resolved_at ?? 'resolved'}
              className="stamp rounded-full border-2 border-primary bg-done px-3 py-0.5 font-heading text-xs font-semibold text-ink"
            >
              resolved ✓
            </span>
          )}
        </div>
      </header>

      <p
        className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-ink${isPreview ? ' note-body-clamped cursor-pointer' : ''}`}
        onClick={(e) => {
          if (!isPreview) return
          if ((e.target as HTMLElement).closest('a')) return
          if (typeof window !== 'undefined' && window.getSelection()?.toString()) return
          onOpenFull?.()
        }}
      >
        {note.body && <LinkedText text={note.body} />}
      </p>

      {note.photo_path && !isPreview && (
        <SignedImage
          path={note.photo_path}
          alt={`Photo added by ${authorName}`}
          fit={imageFit}
          expandable
          downloadName={noteDownloadName(note, mine ? myName : authorName)}
          onImageLoad={onImageLoad}
        />
      )}

      {isPreview && note.is_draft && <div className="flex justify-end">{previewExtras}</div>}

      {note.kind === 'wish' && !note.is_draft && (
        <div className="flex flex-col gap-2 pt-1">
          <div className="segmented-tray grid grid-cols-3" role="group" aria-label="Wish status">
            {STATUS_ORDER.map((s) => {
              const active = note.status === s
              const locked = isResolved && s !== 'resolved'
              const requestedPill = s === 'resolved' && pendingResolve
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={active}
                  disabled={busy || locked}
                  title={locked ? 'Resolved wishes cannot be changed back' : undefined}
                  onClick={() => handleStatusClick(s)}
                  className={`segmented-btn !min-h-[38px] !px-2 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? 'segmented-btn-active'
                      : requestedPill
                        ? '!border-dashed !border-primary bg-card2 text-ink'
                        : ''
                  }`}
                >
                  {STATUS_LABEL[s]}
                </button>
              )
            })}
          </div>

          {awaitingMyApproval && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-card2 px-3.5 py-2.5 text-sm"
            >
              <span className="font-semibold text-ink">
                {otherLabel} asked to mark this wish resolved ✨
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary min-h-[44px] !px-4 text-xs"
                  disabled={busy}
                  onClick={() => setConfirmMode('author-approve')}
                >
                  Approve &amp; resolve
                </button>
                <button
                  type="button"
                  className="btn-soft min-h-[44px] !px-4 text-xs"
                  disabled={busy}
                  onClick={() => void respondResolve(false)}
                >
                  Not yet
                </button>
              </div>
            </div>
          )}

          {iRequestedResolve && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-line bg-bg px-3.5 py-2.5 text-sm"
            >
              <span className="text-ink-soft">
                Saving your spot until {authorName} approves marking this resolved ☁️
              </span>
              <button
                type="button"
                className="btn-soft min-h-[44px] !px-4 text-xs"
                disabled={busy}
                onClick={() => void respondResolve(false)}
              >
                Cancel request
              </button>
            </div>
          )}
        </div>
      )}

      {!note.is_draft && (
        <ReactionBar
          targetTable="notes"
          targetId={note.id}
          reactions={reactions}
          onChange={onReactionChange}
          trailing={isPreview ? previewExtras : undefined}
        />
      )}

      {(canShareDraft || canEdit || canDelete) && (
        <footer className="flex flex-wrap gap-2 border-t border-line pt-3">
          {canShareDraft && (
            <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => void shareDraft()}>
              Share it
            </button>
          )}
          {canEdit && (
            <button type="button" className="btn-soft text-sm" disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
          {canDelete && (
            <button type="button" className="btn-soft text-sm" disabled={busy} onClick={() => void softDelete()}>
              Delete
            </button>
          )}
        </footer>
      )}

      {confirmMode &&
        createPortal(
          <div
            className="sheet-backdrop fixed inset-0 z-[55] flex items-end justify-center overscroll-none scrim p-0 md:items-center md:p-6"
            onMouseDown={() => {
              if (!busy) setConfirmMode(null)
            }}
          >
            <div
              ref={confirmRef}
              role="dialog"
              aria-modal="true"
              data-wish-confirm={confirmMode}
              aria-label={
                confirmMode === 'author-resolve' || confirmMode === 'author-approve'
                  ? 'Mark this wish as resolved?'
                  : confirmMode === 'other-request'
                    ? 'Send resolve request?'
                    : 'Cancel resolve request?'
              }
              className="sheet-panel pop-in safe-bottom max-h-[85dvh] w-full max-w-md overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-bubble bg-bg p-5 shadow-lift md:rounded-bubble"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-xl font-semibold">
                  {confirmMode === 'author-resolve' || confirmMode === 'author-approve'
                    ? 'Mark this wish as resolved?'
                    : confirmMode === 'other-request'
                      ? 'Send resolve request?'
                      : 'Cancel resolve request?'}
                </h2>
                <button
                  type="button"
                  className="btn-soft flex h-10 w-10 !min-h-[40px] shrink-0 items-center justify-center rounded-full !p-0"
                  disabled={busy}
                  onClick={() => setConfirmMode(null)}
                  aria-label="Close"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>

              {(confirmMode === 'author-resolve' || confirmMode === 'author-approve') && (
                <div className="flex flex-col gap-4">
                  <p className="text-sm text-ink-soft">
                    Once this wish is marked resolved, it can&apos;t be changed back to open or talked about.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={() =>
                        void (confirmMode === 'author-approve' ? respondResolve(true) : setStatus('resolved'))
                      }
                    >
                      {busy ? 'Saving…' : 'Yes, mark resolved'}
                    </button>
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={busy}
                      onClick={() => setConfirmMode(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {confirmMode === 'other-request' && (
                <div className="flex flex-col gap-4">
                  <p className="text-sm text-ink-soft">
                    Only {authorName} can mark this wish as resolved. It will stay{' '}
                    <strong>{STATUS_LABEL[note.status ?? 'open']}</strong> until {authorName} approves your request.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={() => void requestResolve()}
                    >
                      {busy ? 'Sending…' : 'Send for approval'}
                    </button>
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={busy}
                      onClick={() => setConfirmMode(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {confirmMode === 'other-cancel' && (
                <div className="flex flex-col gap-4">
                  <p className="text-sm text-ink-soft">
                    You already asked {authorName} to approve marking this wish as resolved. Would you like to cancel
                    that request?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={busy}
                      onClick={() => void respondResolve(false)}
                    >
                      {busy ? 'Cancelling…' : 'Cancel request'}
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={() => setConfirmMode(null)}
                    >
                      Keep waiting
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </article>
  )
}
