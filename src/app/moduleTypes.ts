import type { ComponentType, LazyExoticComponent, ReactNode } from 'react'

export interface TabDef {
  id: string
  label: string
  /** Lazy-loaded or direct component for this tab. Tabs without one show a gentle "still being built" screen. */
  component?: LazyExoticComponent<ComponentType> | ComponentType
  element?: ReactNode
}

export interface ModuleDef {
  id: string
  path: string
  name: string
  shortName?: string
  emoji: string
  blurb: string
  tabs: TabDef[]
}
