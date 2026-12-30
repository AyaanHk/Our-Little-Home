import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useToast } from '../app/Toast'
import {
  REACTION_OPTIONS,
  fetchReactionsForTargets,
  reactionEmoji,
  upsertReaction,
  type ReactionKind,
  type ReactionRow,
  type ReactionTargetTable,
} from '../lib/reactions'
import { preferredName } from '../lib/names'

export function ReactionBar({
  targetTable,
  targetId,
  reactions: reactionsProp,
  onChange,
  compact = false,
  allowKeep = true,
  allowReply = true,
  trailing,
}: {
  targetTable: ReactionTargetTable
  targetId: string
  reactions?: readonly ReactionRow[]
  onChange?: (targetId: string, updated: ReactionRow | null, userId: string) => void
  compact?: boolean
  allowKeep?: boolean
  allowReply?: boolean
  /** Optional content pinned to the right end of the same button row (e.g. "Read full note"). */
  trailing?: ReactNode
}) {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const meId = profile?.id ?? ''
  const otherLabel = preferredName(other, 'Your love')
  const [selfReactions, setSelfReactions] = useState<ReactionRow[]>([])

  useEffect(() => {
    if (reactionsProp !== undefined || !meId || !targetId) return
    let alive = true
    void fetchReactionsForTargets(targetTable, [targetId]).then((map) => {
      if (alive) setSelfReactions(map.get(targetId) ?? [])
    })
    return () => {
      alive = false
    }
  }, [reactionsProp, meId, targetTable, targetId])

  const reactions = reactionsProp ?? selfReactions
  const applyChange = (id: string, updated: ReactionRow | null, userId: string) => {
    if (onChange) {
      onChange(id, updated, userId)
    } else {
      setSelfReactions((prev) => {
        const next = prev.filter((r) => r.user_id !== userId)
        if (updated) next.push(updated)
        return next
      })
    }
  }

  const mine = reactions.find((r) => r.user_id === meId) ?? null
  const theirs = reactions.find((r) => r.user_id !== meId && (r.kind || r.reply)) ?? null

  const [openPicker, setOpenPicker] = useState(false)
  const [replyOpen, setReplyOpen] = useState(false)
  const [replyText, setReplyText] = useState(mine?.reply ?? '')
  const [saving, setSaving] = useState(false)
  const [floatHeart, setFloatHeart] = useState<string | null>(null)

  useEffect(() => {
    setReplyText(mine?.reply ?? '')
  }, [mine?.reply])

  const triggerFloat = (emoji: string) => {
    setFloatHeart(emoji)
    window.setTimeout(() => setFloatHeart(null), 900)
  }

  const pickKind = async (kind: ReactionKind) => {
    if (!meId || saving) return
    const nextKind: ReactionKind | '' = mine?.kind === kind ? '' : kind
    setSaving(true)
    const { row, error } = await upsertReaction({
      targetTable,
      targetId,
      kind: nextKind,
    })
    setSaving(false)
    if (error) {
      show({ message: error })
      return
    }
    applyChange(targetId, row, meId)
    setOpenPicker(false)
    if (nextKind) triggerFloat(reactionEmoji(nextKind))
  }

  const toggleKeep = async () => {
    if (!meId || saving) return
    const nextKeep = !(mine?.keep ?? false)
    setSaving(true)
    const { row, error } = await upsertReaction({
      targetTable,
      targetId,
      keep: nextKeep,
    })
    setSaving(false)
    if (error) {
      show({ message: error })
      return
    }
    applyChange(targetId, row, meId)
    show({ message: nextKeep ? 'Saved to your favorites shelf 💗' : 'Removed from favorites shelf' })
  }

  const saveReply = async (e: FormEvent) => {
    e.preventDefault()
    if (!meId || saving) return
    setSaving(true)
    const { row, error } = await upsertReaction({
      targetTable,
      targetId,
      reply: replyText.trim(),
    })
    setSaving(false)
    if (error) {
      show({ message: error })
      return
    }
    applyChange(targetId, row, meId)
    setReplyOpen(false)
  }

  return (
    <div className="relative mt-1.5 flex flex-col gap-1.5">
      {floatHeart && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-5 left-2 animate-bounce text-lg motion-reduce:hidden"
        >
          {floatHeart}
        </span>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpenPicker((v) => !v)}
          disabled={saving || !meId}
          aria-expanded={openPicker}
          aria-label={mine?.kind ? `Change reaction (${mine.kind})` : 'React to this'}
          className={`inline-flex min-h-[34px] items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition-transform active:scale-95 ${
            mine?.kind
              ? 'border-primary bg-paper-tint text-ink'
              : 'border-paper-line bg-paper text-ink-soft hover:text-ink'
          }`}
        >
          <span aria-hidden="true">{mine?.kind ? reactionEmoji(mine.kind) : '🤍'}</span>
          {!compact && <span>{mine?.kind ? 'Reacted' : 'React'}</span>}
        </button>

        {theirs?.kind && (
          <span
            className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-card2 px-2 text-xs text-ink"
            title={`${otherLabel} reacted`}
          >
            <span aria-hidden="true">{reactionEmoji(theirs.kind)}</span>
            <span className="text-[11px] font-semibold text-ink-soft">{otherLabel}</span>
          </span>
        )}

        {allowReply && (
          <button
            type="button"
            onClick={() => setReplyOpen((v) => !v)}
            className="inline-flex min-h-[34px] items-center rounded-full border border-paper-line bg-paper px-2.5 text-xs font-semibold text-ink-soft hover:text-ink"
          >
            {mine?.reply ? 'Edit note' : 'Reply'}
          </button>
        )}

        {allowKeep && (
          <button
            type="button"
            onClick={() => void toggleKeep()}
            disabled={saving || !meId}
            aria-pressed={Boolean(mine?.keep)}
            aria-label={mine?.keep ? 'Remove from favorites shelf' : 'Keep on favorites shelf'}
            title={mine?.keep ? 'Kept on your favorites shelf (private)' : 'Keep on your favorites shelf (private)'}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition-transform active:scale-95 ${
              mine?.keep
                ? 'border-primary bg-paper-tint text-primary'
                : 'border-paper-line bg-paper text-ink-soft hover:text-ink'
            }`}
          >
            <span aria-hidden="true">{mine?.keep ? '🔖' : '📌'}</span>
            {!compact && <span>{mine?.keep ? 'Kept' : 'Keep'}</span>}
          </button>
        )}

        {trailing && <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">{trailing}</div>}
      </div>

      {openPicker && (
        <div
          role="group"
          aria-label="Pick a reaction"
          className="flex flex-wrap items-center gap-1 rounded-2xl border border-paper-line bg-paper p-1.5 shadow-soft"
        >
          {REACTION_OPTIONS.map((opt) => (
            <button
              key={opt.kind}
              type="button"
              onClick={() => void pickKind(opt.kind)}
              aria-label={opt.label}
              aria-pressed={mine?.kind === opt.kind}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-lg transition-transform hover:scale-110 active:scale-95 ${
                mine?.kind === opt.kind ? 'bg-card2 ring-2 ring-primary' : 'hover:bg-paper-tint'
              }`}
            >
              {opt.emoji}
            </button>
          ))}
        </div>
      )}

      {(mine?.reply || theirs?.reply) && !replyOpen && (
        <div className="flex flex-col gap-0.5 pl-1">
          {mine?.reply && (
            <p className="font-hand text-base leading-snug text-ink">
              <span className="font-sans text-[11px] font-semibold uppercase tracking-wide text-ink-soft">You: </span>
              {mine.reply}
            </p>
          )}
          {theirs?.reply && (
            <p className="font-hand text-base leading-snug text-ink">
              <span className="font-sans text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                {otherLabel}:{' '}
              </span>
              {theirs.reply}
            </p>
          )}
        </div>
      )}

      {replyOpen && (
        <form onSubmit={(e) => void saveReply(e)} className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <input
            type="text"
            maxLength={280}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Write a tiny line back…"
            className="input min-w-[160px] flex-1 py-1.5 font-hand text-base"
            aria-label="Reply note"
          />
          <button type="submit" disabled={saving} className="btn-primary min-h-[38px] px-3 py-1 text-xs">
            Save
          </button>
          <button
            type="button"
            onClick={() => setReplyOpen(false)}
            className="btn-soft min-h-[38px] px-3 py-1 text-xs"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  )
}
