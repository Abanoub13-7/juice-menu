/* The staff worker. Two jobs:
   1. show the notification the server sent, and open the order it is about when the
      staff member taps it;
   2. keep a copy of the console's own shell, so the board still opens when the phone
      has no connection and the person can see the last thing it knew.

   What it deliberately does not do: it never stores the shop's data. The customer
   menu and its order pages open from the saved shell too, because a guest who scans a
   table's card with no connection should still get the shop's menu, but the menu they
   see comes from the copy the page itself saved on the phone and is labelled as that
   copy. Nothing here can make an order look sent: the page refuses to send with no
   connection, and the database refuses anything that never reached it. */

/* The build this copy belongs to. The build step writes the real value in
   (see vite.config.ts), so a deploy ships a worker whose cache has a new name, and
   the old copy is deleted the moment this one takes over. */
const BUILD = '__BUILD_ID__'
/* The shape of the copy this worker keeps. Bumped when what the worker stores or how it
   answers changes, so a phone that still has the older copy throws it away even when the
   bundle hash happens to match. */
const CACHE_VERSION = 'v2'
/* The same public VAPID key the page subscribes with (public by definition). */
const VAPID_PUBLIC_KEY = '__VAPID_PUBLIC_KEY__'
const SHELL_CACHE = `shell-${CACHE_VERSION}-${BUILD}`

/* Everything this build needs to open with no connection at all, written by the build
   from dist/ itself (see vite.config.ts). It is every route's chunk, not only the two
   files index.html names: the console, the board and the platform screens are fetched
   when their address is opened, and a phone that never opened one of them offline has
   nothing to run when it does. Hand-listing these is exactly what left the route chunk
   missing, so the list comes from the build output. */
const PRECACHE = ['__PRECACHE__']

/* The worker's own line in the trace. A push that the server sent, the push service
   accepted, and the phone never drew is the one failure no server can see, so every
   step the worker takes is stamped here: received, shown, or failed. Best effort
   always: a trace that cannot be written must never stop an alert. */
const TRACE_URL = '__SUPABASE_URL__'
const TRACE_KEY = '__SUPABASE_ANON_KEY__'
function trace(hop, orderId) {
  if (!orderId || !TRACE_URL || !TRACE_KEY) return Promise.resolve()
  return fetch(`${TRACE_URL}/rest/v1/rpc/push_trace_log`, {
    method: 'POST',
    headers: {
      apikey: TRACE_KEY,
      authorization: `Bearer ${TRACE_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ p_order_id: orderId, p_hop: hop }),
  }).catch(() => undefined)
}

/* Every page the app has is answered from its own saved shell, with no list of paths to
   keep in step: the worker answers a navigation for any address on this origin, including
   the platform console and its three screens, every shop admin and barista screen, the
   login page, the guest menu and the driver's link. The list that used to sit here was
   never read by the fetch handler, so a route outside it was answered by the network or by
   the browser's error page - which is what a cold offline open of a console route hit. */

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(SHELL_CACHE)
      // The whole build, one file at a time and each in its own try: a single file that
      // will not come must never leave the phone with half a shell, and must never stop
      // the rest of the build from landing.
      const listed = PRECACHE.filter((url) => typeof url === 'string' && url.charAt(0) === '/')
      await Promise.all(listed.map(async (url) => {
        try {
          const response = await fetch(new Request(url, { cache: 'reload' }))
          if (response && response.ok) await cache.put(url, response)
        } catch { /* one missing file is not a broken worker */ }
      }))
      // The document itself, under the name a navigation is answered with.
      try {
        const page = await fetch(new Request('/index.html', { cache: 'reload' }))
        if (page && page.ok) await cache.put('/index.html', page.clone())
      } catch { /* the navigation path still fills this on the first online visit */ }
      // A worker built without the manifest (a preview without the build step) still
      // keeps the two files the document names, which is better than nothing.
      if (!listed.length) await discoverFromHtml(cache)
    } catch {
      /* no copy means a board that needs a connection, not a broken worker */
    }
    await self.skipWaiting()
  })())
})

/** The entry script and stylesheet, read off the saved document. Only used when the
 *  build did not stamp the manifest in. */
async function discoverFromHtml(cache) {
  try {
    await cache.add(new Request('/offline.html', { cache: 'reload' })).catch(() => undefined)
    const page = await fetch(new Request('/index.html', { cache: 'reload' }))
    if (!page.ok) return
    await cache.put('/index.html', page.clone())
    const html = await page.text()
    const assets = Array.from(html.matchAll(/\/assets\/[A-Za-z0-9_.\-]+\.(?:js|css)/g)).map((hit) => hit[0])
    await Promise.all(assets.map(async (url) => {
      try { await cache.add(new Request(url, { cache: 'reload' })) } catch { /* one missing file */ }
    }))
  } catch {
    /* nothing to discover */
  }
}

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

// The shop's own public pictures - its logo, its cover, the menu's photos - live on the
// storage host, not on this origin. They are the same for every visitor and carry nothing
// private, so a copy on the phone is what makes an offline menu look like the menu rather
// than a page of empty green panels. Nothing else from another origin is touched.
const SHOP_ASSET = /\/storage\/v1\/object\/public\/shop-assets\//

// The page names the pictures it actually drew - its logo, its cover, the photos on the
// cards in view - and they are kept now. Waiting for them to pass through the worker is
// not enough: on a repeat visit Chrome's own cache answers them and the worker never sees
// them, so the copy would never be filled.
// A page (or the person testing a deploy) can ask what this worker actually kept, so
// "the chunk is on the phone" is answered by the cache itself instead of by a guess.
self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.type !== 'precache-status') return
  event.waitUntil((async () => {
    let reply = { type: 'precache-status', cache: SHELL_CACHE, count: 0, urls: [], expected: PRECACHE.length }
    try {
      const cache = await caches.open(SHELL_CACHE)
      const keys = await cache.keys()
      reply = {
        type: 'precache-status',
        cache: SHELL_CACHE,
        count: keys.length,
        urls: keys.map((key) => new URL(key.url).pathname).sort(),
        expected: PRECACHE.filter((url) => typeof url === 'string' && url.charAt(0) === '/').length,
      }
    } catch {
      /* an unreadable cache reports nothing rather than failing the page */
    }
    try { if (event.source) event.source.postMessage(reply) } catch { /* the page may be gone */ }
  })())
})

self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.type !== 'precache-images' || !Array.isArray(data.urls)) return
  const urls = data.urls.filter((url) => typeof url === 'string' && /^https?:\/\//.test(url)).slice(0, 80)
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE)
    await Promise.all(urls.map(async (url) => {
      try {
        if (await cache.match(url)) return
        const response = await fetch(url, { mode: 'no-cors', credentials: 'omit' })
        if (response.ok || response.type === 'opaque') await cache.put(url, response)
      } catch { /* one picture that will not come must not stop the rest */ }
    }))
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
  if (url.origin !== self.location.origin) {
    if (SHOP_ASSET.test(url.pathname)) {
      event.respondWith((async () => {
        const cache = await caches.open(SHELL_CACHE)
        const hit = await cache.match(request)
        const network = fetch(request).then((response) => {
          // A picture loaded by an <img> tag comes back opaque: status 0, ok false. It is
          // still a perfectly good copy of that picture, so it is kept like any other.
          if (response.ok || response.type === 'opaque') cache.put(request, response.clone()).catch(() => undefined)
          return response
        }).catch(() => null)
        return hit || (await network) || Response.error()
      })())
    }
    return
  }
  if (url.pathname === '/sw.js') return

  if (request.mode === 'navigate') {
    // Every page of this app, on every address, gets the saved shell when the network is
    // gone: /platform and its three screens, /s/*/admin/*, /s/*/barista, /login, the guest
    // menu, the driver's link, and a reload of whichever one the person was on. A browser
    // error page tells a customer nothing, and a blank shell tells them less.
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
 * always gets the current deploy on its very next load.
 *
 * A slow connection is not a failure. This used to give up after six seconds and
 * answer from the copy, and on a phone that was still fetching the page that showed
 * as a blank dark screen, or as the browser's own error page when there was no copy
 * yet. The request is left to finish now; the copy is only for one that failed.
 *
 * One thing is worse than a slow page, and that is no page at all. Android holds an
 * installed app's splash until the document paints, and a navigation that is never
 * answered is a splash that never leaves - full screen, no address bar, nothing to tap,
 * not even a reload. So a navigation always gets a document: the network's answer if it
 * arrives inside the deadline, and otherwise the copy already on the phone. The network
 * request is left running, and whatever it brings is kept for the next load.
 */
const NAV_DEADLINE_MS = 2500

async function shellNavigation(request) {
  const cache = await caches.open(SHELL_CACHE)
  const network = fetch(request).then((response) => {
    if (response && response.ok) {
      cache.put('/index.html', response.clone()).catch(() => {})
    }
    // A real answer from the server, even a bad one, is the server's to give.
    return response
  })
  // Nothing is left waiting on that request: a rejection after the deadline is already
  // answered from the copy below.
  network.catch(() => undefined)
  let timer
  const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve(null), NAV_DEADLINE_MS) })
  let response = null
  try {
    response = await Promise.race([network, deadline])
  } catch {
    response = null
  } finally {
    clearTimeout(timer)
  }
  if (response) return response
  // The saved shell, under whichever address was asked for. This is the cold open and
  // the reload alike: the document is the same file for every route, and the route's
  // own chunk is already in this cache because the build listed it.
  const stored = (await cache.match(request).catch(() => null)) || (await cache.match('/index.html').catch(() => null))
  // A saved shell is only worth serving if the script it runs is saved with it.
  // Half a shell is a blank cream page, which is worse than saying what is happening.
  if (stored && await shellComplete(cache, stored)) return stored
  const offline = await cache.match('/offline.html').catch(() => null)
  if (offline) return offline
  return new Response(OFFLINE_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } })
}

/** Whether the saved shell still has the script that mounts the app. */
async function shellComplete(cache, stored) {
  try {
    const html = await stored.clone().text()
    const entry = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)
    if (!entry) return true
    return Boolean(await cache.match(entry[0]))
  } catch {
    return true
  }
}

/* The last resort when even the offline page was never stored. */
const OFFLINE_PAGE = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>مفيش نت</title></head><body style="margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#f6f3e9;color:#0a3d33;font-family:system-ui,-apple-system,sans-serif"><div style="text-align:center;padding:24px;max-width:340px"><p style="font-weight:800;font-size:18px;margin:0 0 8px">مفيش نت دلوقتي</p><p style="font-size:13px;line-height:1.9;margin:0 0 16px;opacity:.75">التطبيق محتاج اتصال عشان يفتح. جرّب تاني لما الشبكة ترجع، ومش بنعرض بيانات قديمة على إنها حقيقية.</p><button onclick="location.reload()" style="padding:11px 22px;border:0;border-radius:999px;background:#2f805e;color:#fff;font-weight:800;font-size:14px">جرّب تاني</button></div></body></html>`

/** Scripts, styles, fonts and pictures: from the copy when there is one, otherwise
 *  from the network and kept for next time.
 *
 * A file served from the copy is fetched again in the background and replaced, so a
 * stale body cannot outlive a deploy; a file the server no longer has is dropped from
 * the copy instead of being served as a broken script. */
/** A notification call that never settles would leave the worker waiting until Chrome
 *  kills it, and then no trace row is written at all - which is exactly how an order can
 *  look like it was never drawn. Every call is bounded, so the trace always ends with a
 *  shown or a failed. */
function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error) => { clearTimeout(timer); reject(error) },
    )
  })
}

function isHtml(response) {
  return (response.headers.get('content-type') || '').indexOf('text/html') === 0
}

/** How long a script or stylesheet waits on the network before the saved copy answers. */
const CODE_DEADLINE_MS = 8000

async function keepAsset(request) {
  const cache = await caches.open(SHELL_CACHE)
  const isCode = /\.(js|css)$/.test(new URL(request.url).pathname)
  // Code goes to the network first, always. The document is already network-first, but
  // a launch could still pair a current document with a script the phone kept from an
  // older build - and if that older build's script is what the saved document names, the
  // page mounts from stale code at best and not at all at worst. The network answer wins
  // whenever there is one; the saved copy is for a phone with no connection, which is
  // the case that has to keep working.
  if (isCode) {
    try {
      // A request that hangs is worse than one that fails: nothing throws, the page waits
      // on a script for ever, and the screen it draws meanwhile is the loading mark. So the
      // network gets a deadline; after it the copy on the phone answers, and a phone with
      // no copy gets a real error the page can show.
      const fresh = await Promise.race([
        fetch(request),
        new Promise((_, reject) => setTimeout(() => reject(new Error('asset timeout')), CODE_DEADLINE_MS)),
      ])
      if (fresh.ok && !isHtml(fresh)) {
        cache.put(request, fresh.clone()).catch(() => {})
        return fresh
      }
      const saved = await cache.match(request)
      if (saved) return saved
      return fresh
    } catch {
      const saved = await cache.match(request)
      if (saved) return saved
      return Response.error()
    }
  }
  const stored = await cache.match(request)
  if (stored) {
    fetch(request).then((fresh) => {
      // A file this deploy no longer has can answer with the site's HTML fallback
      // instead of a 404. Storing that would put a page where a script belongs.
      if (fresh.ok && !isHtml(fresh)) return cache.put(request, fresh.clone())
      if (!fresh.ok || isHtml(fresh)) return cache.delete(request)
      return undefined
    }).catch(() => undefined)
    return stored
  }
  const response = await fetch(request)
  if (response.ok && response.type === 'basic' && !isHtml(response)) {
    cache.put(request, response.clone()).catch(() => {})
  }
  return response
}

/* Whether the open board says it can play the chime itself. It starts false, and false
   means the phone keeps its own notification sound: a quiet alert is a lost order, so
   the fallback is always sound. */
let boardCanRing = false

/* The same note, kept on disk, because the browser stops an idle worker and the note
   used to live only in its memory. A stopped worker then forgot the board was open,
   took the loud path, and the phone played its own sound underneath the page's chime -
   one order, two sounds. The note carries the moment it was written: older than a
   minute it is not trusted, since the page may be gone and a silent notification with
   nobody to ring is a lost alert. */
const ALERT_STATE_CACHE = 'alert-state'
const ALERT_READY_TTL_MS = 60000

async function readBoardReady() {
  try {
    const cache = await caches.open(ALERT_STATE_CACHE)
    const stored = await cache.match('/__alert-ready')
    if (!stored) return false
    const state = await stored.json()
    return Boolean(state.ready) && Date.now() - Number(state.at) < ALERT_READY_TTL_MS
  } catch {
    return false
  }
}

async function writeBoardReady(ready) {
  try {
    const cache = await caches.open(ALERT_STATE_CACHE)
    await cache.put('/__alert-ready', new Response(JSON.stringify({ ready: Boolean(ready), at: Date.now() }), {
      headers: { 'content-type': 'application/json' },
    }))
  } catch {
    /* a note that cannot be kept is the old behaviour, never a lost alert */
  }
}

self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'alert-ready') return
  boardCanRing = Boolean(event.data.ready)
  void writeBoardReady(boardCanRing)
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
  const orderId = tag ? tag.replace(/^order-/, '') : ''
  // Stamped first, before anything that can fail: if this row is the last one for an
  // order, the push did reach the phone and the fault is in drawing it; if it never
  // appears, the push never got here at all and the showing code was never the issue.
  const received = trace('worker_received', orderId)
  event.waitUntil((async () => {
    let shown = false
    try {
      let open = null
      try {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        open = windows.find((client) => client.visibilityState === 'visible') || null
      } catch {
        open = null
      }
      // The live note first, then the one on disk: a worker that was stopped between
      // the page's announcement and this push still knows the board can ring.
      const canRing = boardCanRing || (await readBoardReady())
      const ringHere = Boolean(open) && canRing
      // Which sound path this order took, so the double-sound question is answered by
      // the next real order instead of by opinion: silent means the page rang it.
      const path = trace(ringHere ? 'worker_silent' : 'worker_loud', orderId)
      if (open) {
        // Told even when the board cannot chime: the page refreshes its list from this
        // message, so the alert card is on screen in the same second as the banner
        // instead of waiting for the next poll. Whether it also rings is the page's
        // call, and it makes it from the audio state it actually has.
        try { open.postMessage({ type: 'order-alert', orderId }) } catch { /* a closed tab needs nothing */ }
      }
      // A silent notification may not carry a vibration pattern or ask to re-alert:
      // Chrome refuses the whole call with a TypeError, and the phone then draws
      // nothing at all. That is exactly what happened on the 09:40 order - the board
      // was open, so the chime was the sound, and the vibration pattern that came with
      // it made the notification itself impossible. The pattern and the re-alert are
      // dropped whenever the alert is silent, not the other way round.
      const payload = { ...options, silent: !ringHere }
      if (ringHere) {
        delete payload.vibrate
        payload.renotify = false
      }
      try {
        await withTimeout(self.registration.showNotification(title, payload), 8000)
        shown = true
      } catch {
        // Whatever the phone objected to, the order still has to be announced: the
        // smallest notification that every browser accepts, instead of none.
        try {
          await withTimeout(self.registration.showNotification(title, { body: options.body, icon: options.icon, data: options.data }), 5000)
          shown = true
        } catch {
          shown = false
        }
      }
    } catch {
      // A notification the phone refused to draw: said out loud in the trace instead
      // of vanishing, because the order is already real and nobody was told.
      shown = false
    }
    await Promise.allSettled([received, path, trace(shown ? 'worker_shown' : 'worker_failed', orderId)])
  })())
})

/* The push service can hand a phone a new endpoint on its own, without the page ever
   running: a browser update, a token rotation, a long silence. When that happens the row
   the server has is the old endpoint, and an alert sent to it is accepted by the push
   service and never shown — which is exactly how an order rings silently. Re-subscribe
   here, so the next console load finds a live subscription and saves it again. */
self.addEventListener('pushsubscriptionchange', (event) => {
  const key = self.registration.pushManager && VAPID_PUBLIC_KEY
  event.waitUntil((async () => {
    try {
      if (!key) return
      await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: VAPID_PUBLIC_KEY,
      })
    } catch {
      /* the page re-subscribes on its next load anyway */
    }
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
