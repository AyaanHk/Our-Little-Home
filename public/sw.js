/* global self, URL */
// Our Little Home — minimal Web Push service worker (Phase 5)
// Intentionally does NOT cache app assets yet (deferred to Phase 8 PWA polish)
// so GitHub Pages updates never get stuck behind stale caches.

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let data = {
    title: 'Our Little Home',
    body: 'Something sweet is waiting for you.',
    url: '/',
    type: 'olc-note',
  }

  if (event.data) {
    try {
      const parsed = event.data.json()
      data = {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : data.title,
        body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body : data.body,
        url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
        type: typeof parsed.type === 'string' && parsed.type.trim() ? parsed.type : 'olc-note',
      }
    } catch {
      const text = event.data.text()
      if (text) data.body = text
    }
  }

  const iconUrl = new URL('./icons/icon-192.png', self.registration.scope).href
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: iconUrl,
      badge: iconUrl,
      tag: data.type,
      renotify: true,
      data: { url: data.url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl = event.notification.data && typeof event.notification.data.url === 'string'
    ? event.notification.data.url
    : '/'
  const rel = rawUrl.replace(/^\/+/, '')
  const targetUrl = new URL(rel, self.registration.scope).href

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then(() => client.focus())
          }
          return client.focus()
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }
      return undefined
    }),
  )
})
