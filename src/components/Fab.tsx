import { useEffect, useState, type ReactNode } from 'react'

/**
 * Mobile thumb-reach floating action pill positioned just above the bottom nav bar (UI-07 / K-01).
 * Automatically hides while the user is typing in any text input/textarea/contenteditable.
 */
export function Fab({
  label,
  emoji,
  onClick,
  children,
}: {
  label?: string
  emoji?: string
  onClick?: () => void
  children?: ReactNode
}) {
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    const checkFocus = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) {
        setTyping(false)
        return
      }
      const tag = target.tagName
      setTyping(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable)
    }
    const onIn = (e: FocusEvent) => checkFocus(e.target)
    const onOut = () => {
      window.setTimeout(() => checkFocus(document.activeElement), 80)
    }
    document.addEventListener('focusin', onIn)
    document.addEventListener('focusout', onOut)
    return () => {
      document.removeEventListener('focusin', onIn)
      document.removeEventListener('focusout', onOut)
    }
  }, [])

  if (typing) return null

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-4 lg:hidden"
      style={{ bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))' }}
    >
      {children ? (
        <div className="pointer-events-auto">{children}</div>
      ) : (
        <button
          type="button"
          onClick={onClick}
          className="btn-primary pointer-events-auto !min-h-[48px] !px-5 shadow-lift"
        >
          {emoji && (
            <span
              aria-hidden="true"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/90 text-sm leading-none"
            >
              {emoji}
            </span>
          )}
          <span>{label}</span>
        </button>
      )}
    </div>
  )
}
