import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import { CloseIcon, PhotoUploadIcon } from '../../components/CuteIcons'
import { ImageError, compressImage, imageExtensionFor } from '../../lib/image'
import { makeUuid } from '../../lib/id'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { formatPushTitle, sendPushNotice } from '../../lib/notifications'
import { TAG_LABEL, type Note, type NoteKind, type WishTag } from '../../lib/notes'
import { enqueueOfflineAction, isLikelyOfflineError } from '../../lib/offlineQueue'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'

interface NoteComposerProps {
  editing?: Note
  onDone: () => void
  onCancel?: () => void
}

const TAGS: WishTag[] = ['tiny', 'medium', 'lets_talk']

interface SavedDraft {
  kind: NoteKind
  body: string
  tag: WishTag
  isDraft: boolean
}

function draftKey(userId: string): string {
  return `olc-note-draft|${userId}`
}

function readDraft(userId: string): SavedDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedDraft>
    if (!parsed || typeof parsed.body !== 'string' || !parsed.body.trim()) return null
    return {
      kind: parsed.kind === 'wish' ? 'wish' : 'sweet',
      body: parsed.body,
      tag: parsed.tag === 'medium' || parsed.tag === 'lets_talk' ? parsed.tag : 'tiny',
      isDraft: Boolean(parsed.isDraft),
    }
  } catch {
    return null
  }
}

function clearDraft(userId: string): void {
  try {
    localStorage.removeItem(draftKey(userId))
  } catch {
    // ignore storage errors
  }
}

export function NoteComposer({ editing, onDone, onCancel }: NoteComposerProps) {
  const { profile } = useAuth()
  const { show } = useToast()

  const initialDraft = !editing && profile ? readDraft(profile.id) : null
  const [kind, setKind] = useState<NoteKind>(editing?.kind ?? initialDraft?.kind ?? 'sweet')
  const [body, setBody] = useState(editing?.body ?? initialDraft?.body ?? '')
  const [tag, setTag] = useState<WishTag>(editing?.tag ?? initialDraft?.tag ?? 'tiny')
  const [isDraft, setIsDraft] = useState(editing?.is_draft ?? initialDraft?.isDraft ?? false)
  const [restoredDraft, setRestoredDraft] = useState(Boolean(initialDraft))
  const [file, setFile] = useState<File | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // S16: Keep new-note drafts safely on this device so closing never loses a long note.
  useEffect(() => {
    if (editing || !profile) return
    if (!body.trim()) {
      clearDraft(profile.id)
      return
    }
    try {
      const payload: SavedDraft = { kind, body, tag, isDraft }
      localStorage.setItem(draftKey(profile.id), JSON.stringify(payload))
    } catch {
      // ignore storage quota errors
    }
  }, [editing, profile, kind, body, tag, isDraft])

  if (!profile) return null

  const isWish = kind === 'wish'
  const prompt = isWish ? "Something I'd love a little or a little more of…" : 'Something sweet I noticed…'

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!profile || busy) return
    const trimmed = body.trim()
    if (!trimmed) {
      setErrorMsg('Write a little something first.')
      return
    }
    setErrorMsg('')
    setBusy(true)

    if (editing) {
      const patch: Record<string, unknown> = { body: trimmed }
      if (editing.kind === 'wish') {
        patch.tag = tag
        if (editing.is_draft && !isDraft) patch.is_draft = false
      }
      const { error } = await supabase.from('notes').update(patch).eq('id', editing.id)
      setBusy(false)
      if (error) {
        if (/15 minutes/i.test(error.message ?? '')) {
          show({ message: 'Notes can only be edited within 15 minutes of sending.' })
          onCancel?.()
        } else {
          show({ message: SAVE_PROBLEM })
        }
        return
      }
      show({ message: 'Saved ☁️' })
      if (editing.kind === 'wish' && editing.is_draft && !isDraft) {
        void sendPushNotice({
          type: 'notes',
          tag: `note-${editing.id}`,
          title: `${preferredName(profile, 'Someone')} shared a little wish 🌱`,
          body: 'Open Daily Notes to read it together.',
          url: PATHS.addNote,
        })
      }
      onDone()
      return
    }

    const canQueueOffline = !file && !(isWish && isDraft)
    const clientId = makeUuid()
    const writtenAt = new Date().toISOString()
    const queueNote = () => {
      enqueueOfflineAction(
        profile.id,
        {
          kind: 'note',
          noteKind: kind,
          body: trimmed,
          tag: isWish ? tag : null,
        },
        { clientId, createdAt: writtenAt },
      )
      clearDraft(profile.id)
      setRestoredDraft(false)
      setBody('')
      setIsDraft(false)
      setTag('tiny')
      show({ message: "Saved offline — will sync when you're back 💗" })
      onDone()
    }

    if (canQueueOffline && typeof navigator !== 'undefined' && navigator.onLine === false) {
      setBusy(false)
      queueNote()
      return
    }

    let uploadedPath: string | null = null
    if (file) {
      try {
        const compressed = await compressImage(file)
        const path = `notes/${profile.id}/${makeUuid()}.${imageExtensionFor(compressed)}`
        const { error: upErr } = await supabase.storage
          .from('memories')
          .upload(path, compressed, { contentType: compressed.type || 'image/webp' })
        if (upErr) {
          setBusy(false)
          show({ message: SAVE_PROBLEM })
          return
        }
        uploadedPath = path
      } catch (err) {
        setBusy(false)
        if (err instanceof ImageError) {
          setErrorMsg(err.message)
        } else {
          show({ message: SAVE_PROBLEM })
        }
        return
      }
    }

    const { data: createdRow, error } = await supabase
      .from('notes')
      .insert({
        id: clientId,
        kind,
        body: trimmed,
        tag: isWish ? tag : null,
        is_draft: isWish ? isDraft : false,
        photo_path: uploadedPath,
      })
      .select('id')
      .single()
    const createdId = (createdRow as { id?: string } | null)?.id ?? clientId

    if (error) {
      if (uploadedPath) {
        await supabase.storage.from('memories').remove([uploadedPath])
      }
      setBusy(false)
      if (canQueueOffline && isLikelyOfflineError(error)) {
        queueNote()
        return
      }
      show({ message: SAVE_PROBLEM })
      return
    }

    setBusy(false)
    clearDraft(profile.id)
    setRestoredDraft(false)
    setBody('')
    setFile(null)
    setIsDraft(false)
    setTag('tiny')
    if (fileInputRef.current) fileInputRef.current.value = ''

    const noteTag = createdId ? `note-${createdId}` : undefined
    if (!isWish) {
      show({ message: 'Added something sweet 💗' })
      void sendPushNotice({
        type: 'notes',
        tag: noteTag,
        title: formatPushTitle('note', preferredName(profile, 'Someone')),
        body: 'Open Daily Notes to read it.',
        url: PATHS.addNote,
      })
    } else if (isDraft) {
      show({ message: 'Saved as a draft only you can see 🌱' })
    } else {
      show({ message: 'Little wish added 🌱' })
      void sendPushNotice({
        type: 'notes',
        tag: noteTag,
        title: formatPushTitle('wish', preferredName(profile, 'Someone')),
        body: 'Open Daily Notes to read it together.',
        url: PATHS.addNote,
      })
    }
    onDone()
  }

  return (
    <form onSubmit={onSubmit} className="card flex flex-col gap-4">
      {!editing && restoredDraft && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card2 px-3 py-2 text-xs font-semibold text-ink"
        >
          <span>I kept your words safe 💗</span>
          <button
            type="button"
            className="btn-soft !min-h-[36px] !px-3 text-xs"
            onClick={() => {
              clearDraft(profile.id)
              setRestoredDraft(false)
              setBody('')
              setKind('sweet')
              setTag('tiny')
              setIsDraft(false)
            }}
          >
            Clear draft
          </button>
        </div>
      )}
      {!editing && (
        <div className="segmented-tray grid grid-cols-2" role="group" aria-label="Note type">
          <button
            type="button"
            aria-pressed={kind === 'sweet'}
            onClick={() => setKind('sweet')}
            className={`segmented-btn ${kind === 'sweet' ? 'segmented-btn-active' : ''}`}
          >
            Sweet thing 💗
          </button>
          <button
            type="button"
            aria-pressed={kind === 'wish'}
            onClick={() => setKind('wish')}
            className={`segmented-btn ${kind === 'wish' ? 'segmented-btn-active' : ''}`}
          >
            Little wish 🌱
          </button>
        </div>
      )}

      <label className="flex flex-col gap-1 text-sm font-semibold">
        {prompt}
        <textarea
          className="field min-h-[110px] py-3"
          maxLength={2000}
          placeholder={prompt}
          value={body}
          onChange={(e) => {
            setBody(e.target.value)
            if (errorMsg) setErrorMsg('')
          }}
        />
      </label>

      {isWish && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1 sm:min-w-[260px]">
            <span className="text-sm font-semibold">Size</span>
            <div className="segmented-tray grid grid-cols-3" role="group" aria-label="Size">
              {TAGS.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={tag === t}
                  onClick={() => setTag(t)}
                  className={`segmented-btn !min-h-[38px] !px-2 text-xs ${tag === t ? 'segmented-btn-active' : ''}`}
                >
                  {TAG_LABEL[t]}
                </button>
              ))}
            </div>
          </div>

          {(!editing || editing.is_draft) && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                className="h-5 w-5 accent-[var(--primary)]"
                checked={isDraft}
                onChange={(e) => setIsDraft(e.target.checked)}
              />
              Keep this as a draft only I can see
            </label>
          )}
        </div>
      )}

      {!editing && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Add a photo (optional)</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="file-drop-pill flex-1 text-sm font-semibold text-ink">
              <PhotoUploadIcon className="h-5 w-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                {file ? file.name : 'Choose a photo'}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null)
                  if (errorMsg) setErrorMsg('')
                }}
              />
            </label>
            {file && (
              <button
                type="button"
                className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-card2 px-3 text-xs font-semibold text-ink-soft hover:text-ink"
                onClick={() => {
                  setFile(null)
                  if (fileInputRef.current) fileInputRef.current.value = ''
                }}
              >
                <CloseIcon className="h-3.5 w-3.5" />
                <span>Remove photo</span>
              </button>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-sm font-semibold text-primary">
          {errorMsg}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Tucking it in…' : editing ? 'Save changes' : isWish && isDraft ? 'Save draft' : 'Save note'}
        </button>
        {onCancel && (
          <button type="button" className="btn-soft" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
