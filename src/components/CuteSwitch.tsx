/** Shared cute toggle switch used across all Settings and notification screens (UI-16). */
export function CuteSwitch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[32px] w-[54px] shrink-0 items-center rounded-full border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 ${
        checked ? 'border-primary bg-primary' : 'border-line bg-card2'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-[24px] w-[24px] rounded-full shadow-soft transition-transform ${
          checked ? 'translate-x-[24px] bg-on-primary' : 'translate-x-[2px] bg-bg'
        }`}
      />
    </button>
  )
}
