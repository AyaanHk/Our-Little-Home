interface IconProps {
  className?: string
}

const baseProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
}

export function BackArrowIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </svg>
  )
}

export function ArrowRightIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  )
}

export function ArrowLeftIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </svg>
  )
}

export function ArrowUpIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M12 19V5" />
      <path d="M6 11l6-6 6 6" />
    </svg>
  )
}

export function ArrowDownIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M12 5v14" />
      <path d="M6 13l6 6 6-6" />
    </svg>
  )
}

export function ChevronLeftIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M15 6l-6 6 6 6" />
    </svg>
  )
}

export function ChevronRightIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

export function ChevronDownIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

export function ChevronsLeftIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M11 7l-5 5 5 5" />
      <path d="M18 7l-5 5 5 5" />
    </svg>
  )
}

export function ChevronsRightIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M6 7l5 5-5 5" />
      <path d="M13 7l5 5-5 5" />
    </svg>
  )
}

export function CloseIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M7 7l10 10" />
      <path d="M17 7L7 17" />
    </svg>
  )
}

export function PlayIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} fill="currentColor" strokeWidth={2} className={className}>
      <path d="M7 5.5l12 6.5-12 6.5z" />
    </svg>
  )
}

export function PauseIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} fill="currentColor" strokeWidth={1.6} className={className}>
      <rect x="6" y="5" width="4.2" height="14" rx="1.6" />
      <rect x="13.8" y="5" width="4.2" height="14" rx="1.6" />
    </svg>
  )
}

export function StopIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} fill="currentColor" strokeWidth={1.8} className={className}>
      <rect x="6" y="6" width="12" height="12" rx="3" />
    </svg>
  )
}

export function RefreshIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5" />
      <path d="M20 3.5v5h-5" />
    </svg>
  )
}

export function RotateLeftIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M4 12a8 8 0 1 0 2.34-5.66L4 8.5" />
      <path d="M4 3.5v5h5" />
    </svg>
  )
}

export function RotateRightIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5" />
      <path d="M20 3.5v5h-5" />
    </svg>
  )
}

export function PhotoUploadIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <rect x="3" y="5" width="18" height="14" rx="3.5" />
      <circle cx="9" cy="10" r="1.6" fill="currentColor" stroke="none" />
      <path d="M4.5 17l5-5 4 4 2.5-2.5 3.5 3.5" />
    </svg>
  )
}

export function AudioUploadIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </svg>
  )
}

export function CameraIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <path d="M4 8.5a2.5 2.5 0 0 1 2.5-2.5h1.8l1.2-2h5l1.2 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" />
      <circle cx="12" cy="12.5" r="3.2" />
    </svg>
  )
}

export function PlusIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  )
}

export function CheckIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.8} className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}

export function CalendarIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17" />
      <path d="M8 3.5v3" />
      <path d="M16 3.5v3" />
    </svg>
  )
}

/** Cute rounded teardrop / heart-tipped spinner pointer for the Adventure Wheel. */
export function WheelPointerIcon({ className = 'h-7 w-7' }: IconProps) {
  return (
    <svg
      viewBox="0 0 28 28"
      width="28"
      height="28"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M14 25.5C14 25.5 5 16.2 5 10.2C5 5.4 9 2.5 14 2.5C19 2.5 23 5.4 23 10.2C23 16.2 14 25.5 14 25.5Z"
        fill="var(--primary)"
        stroke="var(--bg)"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="10" r="3.4" fill="var(--bg)" opacity="0.92" />
    </svg>
  )
}

/** Curved left arrow for Doodle Undo (Undo2 style). */
export function UndoIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  )
}

/** Curved right arrow for Doodle Redo (Redo2 style). */
export function RedoIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  )
}

/** Cute rounded tilted eraser icon for Draw Together. */
export function EraserIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <path d="M20 20H7L3 16a2.2 2.2 0 0 1 0-3.1l9.9-9.9a2.2 2.2 0 0 1 3.1 0l4.9 4.9a2.2 2.2 0 0 1 0 3.1L12.5 20" />
      <path d="M7.5 10.5l6 6" />
    </svg>
  )
}

/** Soft rounded plus icon for the expandable color palette trigger. */
export function PalettePlusIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg {...baseProps} strokeWidth={2.2} className={className}>
      <path d="M12 6v12" />
      <path d="M6 12h12" />
    </svg>
  )
}
