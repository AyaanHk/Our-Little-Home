interface AvatarProps {
  name: string
  role: 'a' | 'b'
  size?: number
  done?: boolean
  /** True when we can't see yet whether this person has done it. */
  unknown?: boolean
}

/** A little initial in a circle. A tiny tick appears once that person has done the thing. */
export function Avatar({ name, role, size = 28, done = false, unknown = false }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full font-heading font-semibold text-ink ${role === 'a' ? 'bg-blush' : 'bg-lavender'} ${unknown ? 'border-2 border-dashed border-line opacity-60' : ''} ${!done && !unknown ? 'opacity-70' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.46 }}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
      {done && (
        <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] leading-none text-on-primary">✓</span>
      )}
    </span>
  )
}
