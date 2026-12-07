/* The push worker. It exists for one job: show the notification the server sent, and
   open the order it is about when the staff member taps it.
   It deliberately has no fetch handler, so it never sits between the app and the
   network: the site keeps loading exactly as it did before. */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

/* Whether the open board says it can play the chime itself. It starts false, and false
   means the phone keeps its own notification sound: a quiet alert is a lost order, so
   the fallback is always sound. */
let boardCanRing = false

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'alert-ready') boardCanRing = Boolean(event.data.ready)
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'طلب جديد'
  const tag = typeof data.tag === 'string' ? data.tag : undefined
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    icon: '/apple-touch-icon.png',
    badge: '/apple-touch-icon.png',
    dir: 'rtl',
    lang: 'ar',
    // A per-order tag with renotify: two orders are two separate alerts on screen,
    // not one that quietly replaces the other.
    tag,
    renotify: Boolean(tag),
    // Silent only when the board is on screen and says it can ring: then one sound
    // plays, the shop's own, instead of the phone's default underneath it. With the
    // app closed, in the background, or not yet unlocked for audio, the phone's sound
    // is the only alert there is, so it is kept.
    silent: false,
    // The alert stays until the person deals with it, instead of sliding away after
    // a few seconds while the phone is in a pocket.
    requireInteraction: true,
    // A repeated pattern reads as an alert; a single short buzz reads as a text.
    vibrate: [0, 400, 180, 400, 180, 600],
    data: { url: typeof data.url === 'string' ? data.url : '/' },
  }
  event.waitUntil((async () => {
    let open = null
    try {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      open = windows.find((client) => client.visibilityState === 'visible') || null
    } catch {
      open = null
    }
    const ringHere = Boolean(open) && boardCanRing
    if (ringHere) {
      // The chime starts in the same instant the notification is drawn, instead of
      // waiting for the board's own feed to notice the order a moment later.
      try { open.postMessage({ type: 'order-alert', orderId: tag ? tag.replace(/^order-/, '') : null }) } catch { /* a closed tab needs nothing */ }
    }
    await self.registration.showNotification(title, { ...options, silent: !ringHere })
  })())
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
