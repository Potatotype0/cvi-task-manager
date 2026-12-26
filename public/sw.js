// CVI Tasks service worker: notifications only. Pages are not cached here, so
// people always get the latest version; weak-signal reading uses the app's own cache.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// Some Android browsers offer to install the app only if this is here. It changes nothing: pages load as usual.
self.addEventListener('fetch', () => {})

self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {}
  event.waitUntil(self.registration.showNotification(data.title || 'مهام CVI', {
    body: data.body || '',
    icon: new URL('icons/icon-192.png', self.registration.scope).href,
    badge: new URL('icons/icon-192.png', self.registration.scope).href,
    tag: data.tag || undefined,
    data: { url: data.url || '/' },
  }))
})

// Open the app at the notification's page (#/… because the app uses hash routes).
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = (event.notification.data && event.notification.data.url) || '/'
  const target = new URL('#' + path, self.registration.scope).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows.length) {
      await windows[0].focus()
      windows[0].postMessage({ navigate: path })
      return
    }
    await self.clients.openWindow(target)
  })())
})
