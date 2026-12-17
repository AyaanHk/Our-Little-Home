import { Suspense } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { findModule } from './modules'
import { PillTabs } from '../components/PillTabs'
import { EmptyState } from '../components/EmptyState'

export function ModuleRoute() {
  const { moduleId, tabId } = useParams()
  const module = findModule(moduleId)
  if (!module) return <NotFound />
  if (!tabId) return <Navigate to={`${module.path}/${module.tabs[0].id}`} replace />
  const tab = module.tabs.find((t) => t.id === tabId)
  if (!tab) return <Navigate to={module.path} replace />

  const TabComponent = tab.component
  const content = TabComponent ? <TabComponent /> : tab.element

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex items-center gap-3 bg-card2">
        <Link to="/" className="btn-soft !px-4" aria-label="Back to home">
          <span aria-hidden="true">←</span>
        </Link>
        <span aria-hidden="true" className="text-3xl">{module.emoji}</span>
        <div>
          <h1 className="text-2xl font-semibold leading-tight">{module.name}</h1>
          <p className="text-sm text-ink-soft">{tab.label}</p>
        </div>
      </div>
      <PillTabs module={module} active={tab.id} />
      {content ? (
        <Suspense fallback={<div aria-hidden="true" className="h-56 animate-pulse rounded-card bg-card" />}>
          {content}
        </Suspense>
      ) : (
        <EmptyState title={`${tab.label} — coming soon 🐾`}>
          Biscuit is still arranging the shelves in {module.name}. Check back in the next update!
        </EmptyState>
      )}
    </div>
  )
}

export function NotFound() {
  return (
    <EmptyState title="We couldn't find that spot">
      <Link to="/" className="font-semibold underline">Back to the corner</Link>
    </EmptyState>
  )
}
