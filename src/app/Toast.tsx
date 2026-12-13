import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export interface ToastOptions {
  message: string
  actionLabel?: string
  onAction?: () => void
  durationMs?: number
}

interface ToastState extends ToastOptions {
  id: number
  actionable: boolean
}

interface ToastContextValue {
  show: (opts: ToastOptions) => void
}

const Ctx = createContext<ToastContextValue>({ show: () => undefined })

const MAX_ACTIONABLE = 3

/** Gentle toasts floating safely above the bottom navigation bar. Actionable (Undo) toasts are never clobbered by status messages. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastState[]>([])
  const timersRef = useRef<Map<number, number>>(new Map())
  const idRef = useRef(0)

  const clearTimer = useCallback((id: number) => {
    const t = timersRef.current.get(id)
    if (t !== undefined) {
      window.clearTimeout(t)
      timersRef.current.delete(id)
    }
  }, [])

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id)
      setToasts((cur) => cur.filter((item) => item.id !== id))
    },
    [clearTimer],
  )

  const show = useCallback(
    (opts: ToastOptions) => {
      const id = ++idRef.current
      const actionable = Boolean(opts.actionLabel && opts.onAction)
      const nextToast: ToastState = { ...opts, id, actionable }

      setToasts((cur) => {
        if (!actionable) {
          // Replace any older non-actionable status toast while keeping all Undo/actionable toasts intact.
          for (const t of cur) {
            if (!t.actionable) clearTimer(t.id)
          }
          return [...cur.filter((t) => t.actionable), nextToast]
        }

        // Preserve existing actionable toasts (cap to avoid overflowing small screens).
        const existingActionable = cur.filter((t) => t.actionable)
        const nonActionable = cur.filter((t) => !t.actionable)
        const trimmedActionable = [...existingActionable, nextToast]
        while (trimmedActionable.length > MAX_ACTIONABLE) {
          const dropped = trimmedActionable.shift()
          if (dropped) clearTimer(dropped.id)
        }
        return [...trimmedActionable, ...nonActionable]
      })

      const duration = opts.durationMs ?? 4000
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id)
        setToasts((cur) => cur.filter((item) => item.id !== id))
      }, duration)
      timersRef.current.set(id, timer)
    },
    [clearTimer],
  )

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const t of timers.values()) window.clearTimeout(t)
      timers.clear()
    }
  }, [])

  const value = useMemo(() => ({ show }), [show])

  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 z-[60] flex flex-col items-center gap-2"
        style={{ bottom: 'calc(max(0.75rem, env(safe-area-inset-bottom)) + 5.5rem)' }}
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pop-in pointer-events-auto flex max-w-md items-center gap-3 rounded-full border-2 border-line bg-card px-5 py-2 text-sm font-semibold text-ink shadow-lift"
          >
            <span>{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                className="btn-primary min-h-[44px] !px-4 text-sm"
                onClick={() => {
                  const fn = toast.onAction
                  dismiss(toast.id)
                  fn?.()
                }}
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export function useToast(): ToastContextValue {
  return useContext(Ctx)
}
