interface LoadErrorProps {
  onRetry: () => void
  compact?: boolean
}

export function LoadError({ onRetry, compact = false }: LoadErrorProps) {
  if (compact) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-card2 px-4 py-2 text-sm text-ink-soft"
      >
        <span>Couldn&apos;t refresh just now — showing what we had.</span>
        <button type="button" className="btn-soft min-h-[44px] !px-4 text-xs" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  }

  return (
    <div role="alert" className="card flex flex-col items-start gap-3">
      <p className="font-semibold text-ink">We couldn&apos;t load that just now.</p>
      <button type="button" className="btn-soft" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
