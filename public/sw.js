/* The staff worker. Two jobs:
   1. show the notification the server sent, and open the order it is about when the
      staff member taps it;
   2. keep a copy of the console's own shell, so the board still opens when the phone
      has no connection and the person can see the last thing it knew.

   What it deliberately does not do: it never stores the shop's data, and it never
   answers a navigation for the customer menu, the order page or the driver link.
   Those keep the browser's own failure, so a menu that cannot load can never look
   like a shop that takes orders. */

/* The build this copy belongs to. The build step writes the real value in
   (see vite.config.ts), so a deploy ships a worker whose cache has a new name, and
   the old copy is deleted the moment this one takes over. */
const BUILD = '__BUILD_ID__'
const SHELL_CACHE = `shell-${BUILD}`

/* The console, and only the console. */
const SHELL_PATHS = [
  /^\/s\/[^/]+\/admin(\/|$)/,
  /^\/s\/[^/]+\/barista(\/|$)/,
  /^\/platform(\/|$)/,
  /^\/login\/?$/,
  /^\/shops(\/|$)/,
  /^\/account\//,
  // The driver's own link. It holds no order data offline either: it opens on the
  // same «مفيش نت، جرّب تاني» refusal instead of the browser's error page.
  /^\/d\//,
]

/** The network, or nothing after a few seconds. A phone on dead Wi-Fi can hang a
 *  request for minutes, and the board has to open before that. */
function fetchWithin(request, ms) {
  return Promise.race([
    fetch(request),
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]).catch(() => null)
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(SHELL_CACHE)
      // The whole shell: the page, and the scripts and styles it names, which are
      // fetched from it on first use.
      await cache.add(new Request('/index.html', { cache: 'reload' }))
    } catch {
      /* no copy means a board that needs a connection, not a broken worker */
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(
      names
        .filter((name) => name.startsWith('shell-') && name !== SHELL_CACHE)
        .map((name) => caches.delete(name)),
    )
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }
  // Nothing from another origin is touched: the shop's orders live in the database
  // and belong to whoever is signed in, not to this phone's disk.
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/sw.js') return

  if (request.mode === 'navigate') {
    if (!SHELL_PATHS.some((pattern) => pattern.test(url.pathname))) return
    event.respondWith(shellNavigation(request))
    return
  }

  if (
    /^\/assets\//.test(url.pathname) ||
    /^\/(images|fonts)\//.test(url.pathname) ||
    /\.(png|jpe?g|webp|svg|woff2?|css)$/.test(url.pathname)
  ) {
    event.respondWith(keepAsset(request))
  }
})

/**
 * The console page: the network first, every time.
 *
 * That is the whole guarantee that a cached copy never outlives a deploy. The copy
 * is read only when the network does not answer at all, so a phone that is online
 * always gets the current deploy on its very next load, with no cache lifetime to
 * wait out. The scripts a page names carry the build's own hash in their file name,
 * so even the copy's own assets are replaced rather than reused.
 */
async function shellNavigation(request) {
  const response = await fetchWithin(request, 6000)
  if (response) {
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE)
      cache.put('/index.html', response.clone()).catch(() => {})
    }
    return response
  }
  const cache = await caches.open(SHELL_CACHE)
  const stored = await cache.match('/index.html')
  if (stored) return stored
  return Response.error()
}

/** Scripts, styles, fonts and pictures: from the copy when there is one, otherwise
 *  from the network and kept for next time. */
async function keepAsset(request) {
  const cache = await caches.open(SHELL_CACHE)
  const stored = await cache.match(request)
  if (stored) return stored
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') {
    cache.put(request, response.clone()).catch(() => {})
  }
  return response
}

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
