import type { ReactNode } from 'react'
import { Pup } from './Pup'

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card pop-in mx-auto flex max-w-md flex-col items-center gap-2 text-center">
      <Pup size={110} sleepy />
      <h2 className="text-xl font-semibold">{title}</h2>
      {children && <p className="text-ink-soft">{children}</p>}
    </div>
  )
}
