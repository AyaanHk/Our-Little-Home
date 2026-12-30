/** Soft cream circle wrapping emoji inside solid berry primary buttons (UI-02). */
export function ButtonEmoji({ children }: { children: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/90 text-sm leading-none"
    >
      {children}
    </span>
  )
}
