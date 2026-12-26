import { Component, type ReactNode } from 'react'
import { Pup } from './Pup'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

/** Catches render and lazy-chunk errors (e.g. stale tab after a redeploy) and offers a friendly refresh button (S15). */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <Pup size={96} />
        <div className="flex max-w-sm flex-col gap-1.5">
          <h1 className="font-heading text-2xl font-semibold text-ink">Oops, a tiny hiccup</h1>
          <p className="text-sm text-ink-soft">
            Our little home may have just been updated. Refresh to pick up the freshest version.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn-primary min-h-[44px]"
        >
          Refresh our corner
        </button>
      </main>
    )
  }
}
