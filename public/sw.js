/* global self, URL, setTimeout, caches, fetch, Response */
// sw-version: 0.8.4
// Our Little Home — Web Push + safe offline app-shell service worker (Phase 8)
// - Network-first for HTML navigations with warm offline fallback.
// - Stale-while-revalidate for same-origin static assets.
// - NEVER caches Supabase API, Storage, Auth, Functions, or signed URLs.

const SHELL_CACHE = 'olc-shell-v0.8.4'
const SHELL_URLS = ['./', './index.html', './manifest.webmanifest']
const OFFLINE_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Our Little Home — Offline</title>' +
  '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;' +
  'font-family:system-ui,-apple-system,sans-serif;background:#FFF8F0;color:#5B4466;text-align:center}' +
  '.card{max-width:360px;background:#FFE8EE;border:1.5px solid #F4A6BC;border-radius:24px;padding:28px 22px}' +
  '.icon{width:56px;height:56px;margin:0 auto 12px;display:block}' +
  'h1{margin:0 0 8px;font-size:1.35rem}p{margin:0;line-height:1.5;color:#6E5879}</style></head>' +
  '<body><main class="card">' +
  '<svg class="icon" viewBox="0 0 64 64" aria-hidden="true">' +
  '<circle cx="19" cy="24" r="6" fill="#F4A6BC"/>' +
  '<circle cx="32" cy="17" r="6.5" fill="#F4A6BC"/>' +
  '<circle cx="45" cy="24" r="6" fill="#F4A6BC"/>' +
  '<path d="M32 52c-10-7-17-13.2-17-20.5a9 9 0 0 1 17-4.2 9 9 0 0 1 17 4.2C49 38.8 42 45 32 52z" fill="#B34065"/>' +
  '</svg>' +
  '<h1>You\'re offline right now ☁️</h1>' +
  '<p>Your sweet things are safe and will sync when you\'re back 💗</p></main></body></html>'

function isNeverCacheUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.hostname.endsWith('supabase.co') || parsed.hostname.endsWith('supabase.in')) return true
    if (
      parsed.pathname.includes('/rest/v1/') ||
      parsed.pathname.includes('/storage/v1/') ||
      parsed.pathname.includes('/auth/v1/') ||
      parsed.pathname.includes('/functions/v1/') ||
      parsed.pathname.includes('/object/sign/')
    ) {
      return true
    }
    if (parsed.searchParams.has('token')) return true
    const scopeOrigin = new URL(self.registration.scope).origin
    return parsed.origin !== scopeOrigin
  } catch {
    return true
  }
}

function isStaticAsset(rawUrl) {
  try {
    const p = new URL(rawUrl).pathname
    return p.includes('/assets/') || p.includes('/icons/') || p.endsWith('/manifest.webmanifest')
  } catch {
    return false
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  if (typeof caches !== 'undefined') {
    event.waitUntil(
      caches
        .open(SHELL_CACHE)
        .then((cache) => cache.addAll(SHELL_URLS))
        .catch(() => undefined),
    )
  }
})

self.addEventListener('activate', (event) => {
  const cleanup =
    typeof caches !== 'undefined'
      ? caches
          .keys()
          .then((keys) =>
            Promise.all(
              keys
                .filter((k) => k.startsWith('olc-shell-') && k !== SHELL_CACHE)
                .map((k) => caches.delete(k)),
            ),
          )
          .catch(() => undefined)
      : Promise.resolve()

  event.waitUntil(cleanup.then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  if (typeof caches === 'undefined' || typeof fetch === 'undefined') return
  const req = event.request
  if (!req || req.method !== 'GET') return
  if (isNeverCacheUrl(req.url)) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone()
            void caches
              .open(SHELL_CACHE)
              .then((c) => c.put('./index.html', copy))
              .catch(() => undefined)
          }
          return res
        })
        .catch(() =>
          caches
            .open(SHELL_CACHE)
            .then((c) => c.match('./index.html'))
            .then(
              (cached) =>
                cached ||
                (typeof Response !== 'undefined'
                  ? new Response(OFFLINE_HTML, {
                      status: 200,
                      headers: { 'content-type': 'text/html; charset=utf-8' },
                    })
                  : undefined),
            ),
        ),
    )
    return
  }

  if (isStaticAsset(req.url)) {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const networkPromise = fetch(req)
            .then((res) => {
              if (res && res.ok) {
                void cache.put(req, res.clone()).catch(() => undefined)
              }
              return res
            })
            .catch(() => cached)
          return (
            cached ||
            networkPromise.then((res) => res || (typeof Response !== 'undefined' ? Response.error() : undefined))
          )
        }),
      ),
    )
  }
})

function closeNotificationsByTag(dismissTag, onlyOriginal) {
  return self.registration.getNotifications().then((list) => {
    let closed = 0
    for (const n of list) {
      const dataTag = n.data && typeof n.data.tag === 'string' ? n.data.tag : ''
      if (n.tag === dismissTag || dataTag === dismissTag) {
        if (onlyOriginal && n.data && n.data.takenBack === true) continue
        n.close()
        closed += 1
      }
    }
    return closed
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

// Local in-app dismissal (triggered by Realtime DELETE while the app is open).
self.addEventListener('message', (event) => {
  const msg = event.data
  if (msg && msg.action === 'dismiss' && typeof msg.tag === 'string' && msg.tag.trim()) {
    event.waitUntil(closeNotificationsByTag(msg.tag.trim(), true))
  }
})

// Every push event MUST show a visible notification (required by Safari iOS & Chrome).
self.addEventListener('push', (event) => {
  let data = {
    title: 'Our Little Home',
    body: 'Something sweet is waiting for you.',
    url: '/',
    type: 'olc-note',
    tag: '',
    renotify: true,
    replace: false,
  }

  if (event.data) {
    try {
      const parsed = event.data.json()
      data = {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : data.title,
        body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body : data.body,
        url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
        type: typeof parsed.type === 'string' && parsed.type.trim() ? parsed.type : 'olc-note',
        tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag.trim() : '',
        renotify: parsed.renotify !== false,
        replace: parsed.replace === true,
      }
    } catch {
      const text = event.data.text()
      if (text) data.body = text
    }
  }

  const iconUrl = new URL('./icons/icon-192.png', self.registration.scope).href
  const badgeUrl = new URL('./icons/badge-96.png', self.registration.scope).href
  const notifTag = data.tag || data.type
  const isTakenBack = data.replace === true || (Boolean(data.tag) && data.renotify === false)
  const showOptions = {
    body: data.body,
    icon: iconUrl,
    badge: badgeUrl,
    tag: notifTag,
    // Force repaint when replacing a specific tagged notification so Android OEMs
    // (OneUI/MIUI/Chrome PWA) and iOS WebKit don't leave the previous notification text cached.
    renotify: isTakenBack ? true : data.renotify,
    data: { url: data.url, tag: notifTag, type: data.type, takenBack: isTakenBack },
  }

  const showPromise = isTakenBack
    ? closeNotificationsByTag(notifTag, false)
        .then((closed) => (closed > 0 ? new Promise((resolve) => setTimeout(resolve, 100)) : undefined))
        .then(() => self.registration.showNotification(data.title, showOptions))
    : self.registration.showNotification(data.title, showOptions)

  event.waitUntil(
    Promise.all([
      showPromise,
      notifyOpenClients({ type: 'olc-push-received', action: 'notify', notifType: data.type, tag: notifTag }),
    ]),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/'
  const safePath = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/'
  const rel = safePath.replace(/^\/+/, '')
  const targetUrl = new URL(rel, self.registration.scope).href

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          try {
            client.postMessage({ type: 'olc-navigate', url: safePath })
          } catch {
            // Fall through to focus.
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
