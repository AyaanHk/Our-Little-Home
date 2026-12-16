/* global self, URL */
// sw-version: 0.5.6-r2
// Our Little Home — minimal Web Push service worker (Phase 5)
// Intentionally does NOT cache app assets yet (deferred to Phase 8 PWA polish)
// so GitHub Pages updates never get stuck behind stale caches.

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

function closeNotificationsByTag(dismissTag) {
  return self.registration.getNotifications().then((list) => {
    for (const n of list) {
      const dataTag = n.data && typeof n.data.tag === 'string' ? n.data.tag : ''
      if (n.tag === dismissTag || dataTag === dismissTag) {
        n.close()
      }
    }
  })
}

function notifyOpenClients(message) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        try {
          client.postMessage(message)
        } catch {
          // Ignore clients that cannot receive messages.
        }
      }
    })
    .catch(() => undefined)
}

self.addEventListener('message', (event) => {
  const msg = event.data
  if (msg && msg.action === 'dismiss' && typeof msg.tag === 'string' && msg.tag.trim()) {
    event.waitUntil(closeNotificationsByTag(msg.tag.trim()))
  }
})

self.addEventListener('push', (event) => {
  let data = {
    title: 'Our Little Home',
    body: 'Something sweet is waiting for you.',
    url: '/',
    type: 'olc-note',
    tag: '',
  }

  if (event.data) {
    try {
      const parsed = event.data.json()
      if (parsed && parsed.action === 'dismiss' && typeof parsed.tag === 'string' && parsed.tag.trim()) {
        const dismissTag = parsed.tag.trim()
        event.waitUntil(
          Promise.all([
            closeNotificationsByTag(dismissTag),
            notifyOpenClients({ type: 'olc-push-received', action: 'dismiss', tag: dismissTag }),
          ]),
        )
        return
      }
      data = {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : data.title,
        body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body : data.body,
        url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
        type: typeof parsed.type === 'string' && parsed.type.trim() ? parsed.type : 'olc-note',
        tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag.trim() : '',
      }
    } catch {
      const text = event.data.text()
      if (text) data.body = text
    }
  }

  const iconUrl = new URL('./icons/icon-192.png', self.registration.scope).href
  const badgeUrl = new URL('./icons/badge-96.png', self.registration.scope).href
  const notifTag = data.tag || data.type
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, {
        body: data.body,
        icon: iconUrl,
        badge: badgeUrl,
        tag: notifTag,
        renotify: true,
        data: { url: data.url, tag: notifTag, type: data.type },
      }),
      notifyOpenClients({ type: 'olc-push-received', action: 'notify', notifType: data.type, tag: notifTag }),
    ]),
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
