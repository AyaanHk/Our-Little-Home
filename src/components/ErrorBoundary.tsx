import { Component, type ReactNode } from 'react'
import { recordClientError } from '../lib/errorLog'
import { Pup } from './Pup'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

/** Catches render and lazy-chunk errors (R-13 friendly copy + K-13 sanitized error log). */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error): void {
    recordClientError('ui', error)
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <Pup size={96} />
        <div className="flex max-w-sm flex-col gap-1.5">
          <h1 className="font-heading text-2xl font-semibold text-ink">Something tripped over the pup.</h1>
          <p className="text-sm text-ink-soft">
            Our little home may have just been updated. Try again to pick up the freshest version.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn-primary min-h-[44px]"
        >
          Try again
        </button>
      </main>
    )
  }
}
