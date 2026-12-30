import { createContext, Suspense, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, Navigate, useParams } from 'react-router-dom'
import { findModule } from './modules'
import { PillTabs } from '../components/PillTabs'
import { EmptyState } from '../components/EmptyState'
import { BackArrowIcon } from '../components/CuteIcons'
import { usePetName } from '../lib/usePetName'

const HeaderActionSlotCtx = createContext<HTMLDivElement | null | undefined>(undefined)

/** Per-module quiet tint & motif class (UI-04). */
const MODULE_TINT: Record<string, string> = {
  'daily-notes': 'module-tint-notes',
  'show-up': 'module-tint-showup',
  'our-little-world': 'module-tint-world',
  'play-together': 'module-tint-play',
  adventures: 'module-tint-adventures',
  'reach-out': 'module-tint-reachout',
  memories: 'module-tint-memories',
  'mood-weather': 'module-tint-mood',
  surprises: 'module-tint-surprises',
  settings: 'module-tint-settings',
}

/** Portals a tab's primary action button into the ModuleRoute header; renders inline when standalone. */
export function ModuleHeaderAction({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderActionSlotCtx)
  if (slot === undefined) return <>{children}</>
  if (!slot) return null
  return createPortal(children, slot)
}

export function ModuleRoute() {
  const { moduleId, tabId } = useParams()
  const petName = usePetName()
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null)
  const module = findModule(moduleId)
  if (!module) return <NotFound />
  if (!tabId) return <Navigate to={`${module.path}/${module.tabs[0].id}`} replace />
  const tab = module.tabs.find((t) => t.id === tabId)
  if (!tab) return <Navigate to={module.path} replace />

  const TabComponent = tab.component
  const content = TabComponent ? <TabComponent /> : tab.element
  const tintClass = MODULE_TINT[module.id] ?? ''

  return (
    <HeaderActionSlotCtx.Provider value={headerSlot}>
      <div className="flex flex-col gap-3 sm:gap-3.5">
        {/* Slim unified module header bar (UI-04 + UI-05) */}
        <div className={`module-header-bar flex flex-wrap items-center gap-2 rounded-card px-2 py-1.5 sm:px-3.5 sm:py-2 ${tintClass}`}>
          <Link to="/" className="btn-quiet group flex h-11 w-11 !min-w-0 items-center justify-center rounded-full !p-0" aria-label="Back to home">
            <BackArrowIcon className="h-5 w-5 transition-transform duration-150 group-hover:-translate-x-0.5" />
          </Link>
          <span aria-hidden="true" className="text-xl sm:text-2xl">{module.emoji}</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-heading text-lg font-semibold leading-tight text-ink sm:text-xl">
              <span className="sm:hidden">{module.shortName ?? module.name}</span>
              <span className="hidden sm:inline">{module.name}</span>
            </h1>
            <p className="hidden truncate text-xs text-ink-soft sm:block">{tab.label}</p>
          </div>
          <div ref={setHeaderSlot} className="ml-auto flex shrink-0 flex-wrap items-center gap-2 empty:hidden" />
        </div>
        <PillTabs module={module} active={tab.id} />
        {content ? (
          <Suspense
            fallback={
              <div aria-busy="true" aria-label="Loading" className="flex h-48 items-center justify-center rounded-card bg-paper shadow-soft">
                <span aria-hidden="true" className="heart-loader text-3xl">💗</span>
              </div>
            }
          >
            <div className="page-fade-in">{content}</div>
          </Suspense>
        ) : (
          <EmptyState title={`${tab.label} is getting cozy 🐾`}>
            {petName} is still arranging the shelves in {module.name}.
          </EmptyState>
        )}
      </div>
    </HeaderActionSlotCtx.Provider>
  )
}

export function NotFound() {
  return (
    <EmptyState title="We couldn't find that spot">
      <Link to="/" className="font-semibold underline">Back to Our Little Home</Link>
    </EmptyState>
  )
}
