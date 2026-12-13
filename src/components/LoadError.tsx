interface LoadErrorProps {
  onRetry: () => void
}

export function LoadError({ onRetry }: LoadErrorProps) {
  return (
    <div role="alert" className="card flex flex-col items-start gap-3">
      <p className="font-semibold text-ink">We couldn&apos;t load that just now.</p>
      <button type="button" className="btn-soft" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
