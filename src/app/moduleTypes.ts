import type { ReactNode } from 'react'

export interface TabDef {
  id: string
  label: string
  /** Real content for this tab. Tabs without one show a gentle "still being built" screen. */
  element?: ReactNode
}

export interface ModuleDef {
  id: string
  path: string
  name: string
  emoji: string
  blurb: string
  tabs: TabDef[]
}
