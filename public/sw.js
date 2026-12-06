/* The push worker. It exists for one job: show the notification the server sent, and
   open the order it is about when the staff member taps it.
   It deliberately has no fetch handler, so it never sits between the app and the
   network: the site keeps loading exactly as it did before. */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'طلب جديد'
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    icon: '/apple-touch-icon.png',
    badge: '/apple-touch-icon.png',
    dir: 'rtl',
    lang: 'ar',
    // A per-order tag with renotify: two orders are two separate alerts on screen,
    // not one that quietly replaces the other.
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    renotify: Boolean(data.tag),
    // Never silent. The payload does not ask for quiet, so the phone is free to
    // play its own notification sound and vibrate.
    silent: false,
    // The alert stays until the person deals with it, instead of sliding away after
    // a few seconds while the phone is in a pocket.
    requireInteraction: true,
    // A repeated pattern reads as an alert; a single short buzz reads as a text.
    vibrate: [0, 400, 180, 400, 180, 600],
    data: { url: typeof data.url === 'string' ? data.url : '/' },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const existing = windows.find((client) => client.url.startsWith(self.location.origin))
      if (existing) {
        await existing.focus()
        if (typeof existing.navigate === 'function') {
          try {
            await existing.navigate(target)
          } catch {
            /* a window that refuses to navigate is still focused, which is enough */
          }
        }
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})
