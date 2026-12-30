import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/globals.css'
import { ThemeProvider } from './app/ThemeProvider'
import { AuthProvider } from './app/AuthProvider'
import { App } from './app/App'
import { initInstallPrompt } from './lib/notifications'
import { initTypingReveal } from './lib/typingReveal'

initInstallPrompt()
initTypingReveal()

// T-08: Register SW and notify app softly when a new version is waiting (never auto-reload while typing).
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' })
      .then((reg) => {
        const announce = (worker: ServiceWorker | null | undefined) => {
          if (!worker) return
          window.dispatchEvent(new CustomEvent('olc:sw-update', { detail: { worker } }))
        }
        if (reg.waiting && navigator.serviceWorker.controller) {
          announce(reg.waiting)
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing
          if (!installing) return
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              announce(installing)
            }
          })
        })
        void reg.update().catch(() => undefined)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void reg.update().catch(() => undefined)
          }
        })
      })
      .catch(() => undefined)
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
)
