import { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { Layout } from './Layout'
import { Login } from '../components/Login'
import { NoAccess } from '../components/NoAccess'
import { ConnectionError } from '../components/ConnectionError'
import { SetupNeeded } from '../components/SetupNeeded'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Pup } from '../components/Pup'

const HomePage = lazy(() => import('./HomePage').then((m) => ({ default: m.HomePage })))
const TodayPage = lazy(() => import('./TodayPage').then((m) => ({ default: m.TodayPage })))
const ModuleRoute = lazy(() => import('./ModuleRoute').then((m) => ({ default: m.ModuleRoute })))
const NotFound = lazy(() => import('./ModuleRoute').then((m) => ({ default: m.NotFound })))

const ROUTE_FALLBACK = <div aria-hidden="true" className="h-64 animate-pulse rounded-card bg-card" />

function SwNavigateListener() {
  const navigate = useNavigate()
  useEffect(() => {
    const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null
    if (!sw?.addEventListener) return
    const onMessage = (ev: MessageEvent) => {
      const msg = ev.data as { type?: unknown; url?: unknown } | null
      if (msg?.type === 'olc-navigate' && typeof msg.url === 'string' && msg.url.startsWith('/') && !msg.url.startsWith('//')) {
        navigate(msg.url)
      }
    }
    sw.addEventListener('message', onMessage)
    return () => sw.removeEventListener('message', onMessage)
  }, [navigate])
  return null
}

function SwUpdateToast() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null)

  useEffect(() => {
    const onUpdate = (ev: Event) => {
      const worker = (ev as CustomEvent<{ worker?: ServiceWorker }>).detail?.worker ?? null
      if (worker) setWaitingWorker(worker)
    }
    window.addEventListener('olc:sw-update', onUpdate)
    return () => window.removeEventListener('olc:sw-update', onUpdate)
  }, [])

  if (!waitingWorker) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-line bg-paper px-4 py-2.5 text-sm font-semibold text-ink shadow-lift"
    >
      <span>Our home got a little prettier ✨</span>
      <button
        type="button"
        className="btn-primary !min-h-[36px] !px-3.5 text-xs"
        onClick={() => {
          const active = document.activeElement as HTMLElement | null
          if (active && (active.tagName === 'TEXTAREA' || active.closest('[data-typing-box="true"]'))) {
            // T-08: never interrupt someone mid-message — keep toast open until they finish.
            return
          }
          waitingWorker.postMessage({ type: 'SKIP_WAITING' })
          window.location.reload()
        }}
      >
        Refresh
      </button>
    </div>
  )
}

export function App() {
  const { status } = useAuth()
  if (status === 'unconfigured') return <SetupNeeded />
  if (status === 'loading') {
    return (
      <main className="flex min-h-dvh items-center justify-center" aria-busy="true" aria-label="Loading">
        <Pup size={110} />
      </main>
    )
  }
  if (status === 'signed-out') return <Login />
  if (status === 'no-access') return <NoAccess />
  if (status === 'connection-error') return <ConnectionError />

  return (
    <ErrorBoundary>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <SwNavigateListener />
        <SwUpdateToast />
        <Suspense fallback={ROUTE_FALLBACK}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="today" element={<TodayPage />} />
              <Route path=":moduleId/:tabId?" element={<ModuleRoute />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  )
}
