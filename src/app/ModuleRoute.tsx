import { createContext, Suspense, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { useCornerData } from './CornerData'
import { findModule } from './modules'
import { PillTabs } from '../components/PillTabs'
import { EmptyState } from '../components/EmptyState'

const HeaderActionSlotCtx = createContext<HTMLDivElement | null | undefined>(undefined)

/** Portals a tab's primary action button into the ModuleRoute header; renders inline when standalone. */
export function ModuleHeaderAction({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderActionSlotCtx)
  if (slot === undefined) return <>{children}</>
  if (!slot) return null
  return createPortal(children, slot)
}

export function ModuleRoute() {
  const { moduleId, tabId } = useParams()
  const { settings } = useAuth()
  const { data: corner } = useCornerData()
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null)
  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const module = findModule(moduleId)
  if (!module) return <NotFound />
  if (!tabId) return <Navigate to={`${module.path}/${module.tabs[0].id}`} replace />
  const tab = module.tabs.find((t) => t.id === tabId)
  if (!tab) return <Navigate to={module.path} replace />

  const TabComponent = tab.component
  const content = TabComponent ? <TabComponent /> : tab.element

  return (
    <HeaderActionSlotCtx.Provider value={headerSlot}>
      <div className="flex flex-col gap-3 sm:gap-4">
        <div className="flex flex-wrap items-center gap-2.5 sm:card sm:gap-3 sm:bg-card2">
          <Link to="/" className="btn-quiet !min-w-[44px] !px-3.5" aria-label="Back to home">
            <span aria-hidden="true">←</span>
          </Link>
          <span aria-hidden="true" className="hidden text-3xl sm:inline">{module.emoji}</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-heading text-xl font-semibold leading-tight text-ink sm:text-2xl">
              <span className="sm:hidden">{module.shortName ?? module.name}</span>
              <span className="hidden sm:inline">{module.name}</span>
            </h1>
            <p className="hidden text-sm text-ink-soft sm:block">{tab.label}</p>
          </div>
          <div ref={setHeaderSlot} className="ml-auto flex shrink-0 flex-wrap items-center gap-2 empty:hidden" />
        </div>
        <PillTabs module={module} active={tab.id} />
        {content ? (
          <Suspense fallback={<div aria-hidden="true" className="h-56 animate-pulse rounded-card bg-card" />}>
            {content}
          </Suspense>
        ) : (
          <EmptyState title={`${tab.label} — coming soon 🐾`}>
            {petName} is still arranging the shelves in {module.name}. Check back in the next update!
          </EmptyState>
        )}
      </div>
    </HeaderActionSlotCtx.Provider>
  )
}

export function NotFound() {
  return (
    <EmptyState title="We couldn't find that spot">
      <Link to="/" className="font-semibold underline">Back to the corner</Link>
    </EmptyState>
  )
}
