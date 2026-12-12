import { useEffect, useState } from 'react'

/**
 * Offline for the customer's side of the shop.
 *
 * The menu is built to work with no connection: the shop record and the menu itself are
 * kept on the phone from the last visit, so a guest who has opened the menu once can open
 * it again in a dead spot and browse everything - categories, products, sizes, extras,
 * prices, the shop's details. What he cannot do is send an order, and the screens say so
 * in words instead of failing when he taps.
 *
 * The one thing that was missing is the page itself: the worker that keeps the app's own
 * files on the phone was only ever installed by the console's alert button, so a guest had
 * no copy and an offline reload landed on the browser's error page. It is installed on the
 * shop's pages now, quietly, with no permission asked for.
 */

const WORKER = '/sw.js'

let reloadWired = false

/** Keeps the app's own files on this phone. Never asks for anything, never throws. */
export function ensureShellWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  // A new build installs itself and takes over at once (skipWaiting + clients.claim in
  // the worker). The page that is already open is still running the old scripts, so it
  // reloads once when the new worker takes control. Without this an installed app could
  // sit on an old build for as long as it was never closed.
  if (!reloadWired) {
    reloadWired = true
    let hadController = Boolean(navigator.serviceWorker.controller)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // The first controller a fresh install gets is not an update: nothing to reload.
      if (!hadController) { hadController = true; return }
      try {
        if (sessionStorage.getItem('jm-update-reloaded') === '1') return
        sessionStorage.setItem('jm-update-reloaded', '1')
      } catch { /* no storage: one reload is still better than a stale build */ }
      window.location.reload()
    })
  }
  try {
    void navigator.serviceWorker
      .getRegistration('/')
      .then((existing) => (existing ? existing : navigator.serviceWorker.register(WORKER, { scope: '/' })))
      .then((registration) => registration.update().catch(() => undefined))
      .catch(() => undefined)
  } catch {
    /* a browser without workers still shows the menu, it just needs a connection */
  }
}

/**
 * Hands the worker the pictures this page actually drew, so they are kept for the next
 * visit with no connection. Called once the menu has painted: what is on screen is what a
 * guest would miss.
 */
export function precacheShopImages(urls: string[]): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  const unique = Array.from(new Set(urls.filter(Boolean)))
  if (!unique.length) return
  void navigator.serviceWorker.ready
    .then((registration) => (registration.active ?? navigator.serviceWorker.controller)?.postMessage({ type: 'precache-images', urls: unique }))
    .catch(() => undefined)
}

/** Every picture currently painted on the page, in the order they appear. */
export function drawnImageUrls(): string[] {
  if (typeof document === 'undefined') return []
  return Array.from(document.images)
    .filter((image) => image.currentSrc || image.src)
    .map((image) => image.currentSrc || image.src)
}

/** True while the phone has a connection, and it follows the phone as it changes. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

/** True for a few seconds after the connection comes back, so the page can say so once. */
export function useBackOnline(online: boolean, ms = 3200): boolean {
  const [back, setBack] = useState(false)
  const [wasOffline, setWasOffline] = useState(false)
  useEffect(() => {
    if (!online) { setWasOffline(true); setBack(false); return }
    if (!wasOffline) return
    setBack(true)
    const timer = window.setTimeout(() => setBack(false), ms)
    return () => window.clearTimeout(timer)
  }, [online, wasOffline, ms])
  return back
}
