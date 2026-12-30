/** Gentle banner shown when a saved draft is restored (C-05). */
export function DraftRestoredBanner({
  restoredAt,
  hasPhotoHint = false,
  onStartFresh,
}: {
  restoredAt: string | null
  hasPhotoHint?: boolean
  onStartFresh: () => void
}) {
  if (!restoredAt) return null
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card2 px-3.5 py-2.5 text-sm text-ink"
    >
      <div className="min-w-0">
        <p className="font-semibold">We kept your words safe 💗</p>
        {hasPhotoHint && (
          <p className="text-xs text-ink-soft">Please pick the photo again.</p>
        )}
      </div>
      <button
        type="button"
        onClick={onStartFresh}
        className="btn-quiet !min-h-[44px] !px-3 text-xs font-semibold"
      >
        Start fresh
      </button>
    </div>
  )
}
