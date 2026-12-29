import type { ReactNode } from 'react'
import { Pup } from './Pup'

export function EmptyState({
  title,
  children,
  bare = false,
}: {
  title: string
  children?: ReactNode
  bare?: boolean
}) {
  return (
    <div
      className={`${bare ? 'py-2' : 'card'} pop-in mx-auto flex max-w-md flex-col items-center gap-2 text-center`}
    >
      <Pup size={bare ? 56 : 110} sleepy />
      <h2 className={bare ? 'text-lg font-semibold' : 'text-xl font-semibold'}>{title}</h2>
      {children && <p className={bare ? 'text-sm text-ink-soft' : 'text-ink-soft'}>{children}</p>}
    </div>
  )
}
