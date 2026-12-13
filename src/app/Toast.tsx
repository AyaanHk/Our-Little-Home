import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export interface ToastOptions {
  message: string
  actionLabel?: string
  onAction?: () => void
  durationMs?: number
}

interface ToastState extends ToastOptions {
  id: number
}

interface ToastContextValue {
  show: (opts: ToastOptions) => void
}

const Ctx = createContext<ToastContextValue>({ show: () => undefined })

/** One gentle toast at a time, floating safely above the bottom navigation bar and sheets. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null)
  const timerRef = useRef<number | null>(null)
  const idRef = useRef(0)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const dismiss = useCallback(() => {
    clearTimer()
    setToast(null)
  }, [clearTimer])

  const show = useCallback(
    (opts: ToastOptions) => {
      clearTimer()
      const id = ++idRef.current
      setToast({ ...opts, id })
      const duration = opts.durationMs ?? 4000
      timerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur))
        timerRef.current = null
      }, duration)
    },
    [clearTimer],
  )

  useEffect(() => clearTimer, [clearTimer])

  const value = useMemo(() => ({ show }), [show])

  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 z-[60] flex justify-center"
        style={{ bottom: 'calc(max(0.75rem, env(safe-area-inset-bottom)) + 5.5rem)' }}
      >
        {toast && (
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
                  dismiss()
                  fn?.()
                }}
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}

export function useToast(): ToastContextValue {
  return useContext(Ctx)
}
