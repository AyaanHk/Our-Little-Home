import { useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import { Avatar } from '../../components/Avatar'
import { SignedImage, type ImageDimensions } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { STATUS_LABEL, STATUS_ORDER, TAG_LABEL, type Note, type WishStatus } from '../../lib/notes'
import { selfieFilename } from '../../lib/saveToPhone'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { NoteComposer } from './NoteComposer'

interface NoteCardProps {
  note: Note
  onChanged: (restoredId?: string) => void
  onDeleted?: () => void
  imageFit?: 'contain' | 'natural'
  onImageLoad?: (dims: ImageDimensions) => void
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

export function NoteCard({ note, onChanged, onDeleted, imageFit, onImageLoad }: NoteCardProps) {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)

  if (!profile) return null

  const mine = note.author_id === profile.id
  const authorName = mine ? 'You' : (other?.display_name ?? 'Someone')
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

  async function setStatus(status: WishStatus) {
    if (busy || note.status === status) return
    setBusy(true)
    const { error } = await supabase.rpc('set_wish_status', { p_note: note.id, p_status: status })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    onChanged()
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
    onChanged()
  }

  async function softDelete() {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.from('notes').update({ deleted_at: new Date().toISOString() }).eq('id', note.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    onDeleted?.()
    onChanged()
    show({
      message: 'Note deleted',
      actionLabel: 'Undo',
      durationMs: 10_000,
      onAction: () => {
        void (async () => {
          const { error: undoErr } = await supabase.from('notes').update({ deleted_at: null }).eq('id', note.id)
          if (undoErr) show({ message: SAVE_PROBLEM })
          else onChanged(note.id)
        })()
      },
    })
  }

  return (
    <article className="card flex min-w-0 flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <Avatar name={mine ? profile.display_name : authorName} role={authorRole} size={32} />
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

      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-ink">{note.body}</p>

      {note.photo_path && (
        <SignedImage
          path={note.photo_path}
          alt={`Photo added by ${authorName}`}
          fit={imageFit}
          expandable
          downloadName={noteDownloadName(note, mine ? profile.display_name : authorName)}
          onImageLoad={onImageLoad}
        />
      )}

      {note.kind === 'wish' && !note.is_draft && (
        <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Wish status">
          {STATUS_ORDER.map((s) => {
            const active = note.status === s
            return (
              <button
                key={s}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => void setStatus(s)}
                className={`min-h-[44px] rounded-full border-2 px-4 py-1.5 text-xs font-semibold transition-transform active:scale-95 disabled:opacity-60 ${
                  active ? 'border-primary bg-primary text-on-primary shadow-soft' : 'border-line bg-bg text-ink'
                }`}
              >
                {STATUS_LABEL[s]}
              </button>
            )
          })}
        </div>
      )}

      {mine && (
        <footer className="flex flex-wrap gap-2 border-t border-line pt-3">
          {note.kind === 'wish' && note.is_draft && (
            <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => void shareDraft()}>
              Share it
            </button>
          )}
          <button type="button" className="btn-soft text-sm" disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </button>
          <button type="button" className="btn-soft text-sm" disabled={busy} onClick={() => void softDelete()}>
            Delete
          </button>
        </footer>
      )}
    </article>
  )
}
