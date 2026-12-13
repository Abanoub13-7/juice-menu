/**
 * The programmatic version of clearing this site in the browser.
 *
 * A phone can end up holding a shell it cannot run: a worker that will not update, a
 * cache filled by a build the server no longer has, or a half-written one after the
 * browser was closed mid-update. The page then never mounts, and the only thing that
 * helps is what a person does by hand in the browser settings - clear the site's data.
 * This does that part from inside the page, before the reload: every cache the worker
 * filled goes, and the worker itself is removed, so the next load comes from the server
 * instead of from the copy that cannot run.
 *
 * What is deliberately left alone: the session in localStorage and the copies the
 * console saved for its screens in IndexedDB. A person who is signed in stays signed in,
 * and the saved copies stay with the login that made them.
 */
export async function hardReset(): Promise<void> {
  try {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys()
      await Promise.all(names.map((name) => caches.delete(name).catch(() => false)))
    }
  } catch {
    /* nothing kept, or storage refused: the reload below is still worth a try */
  }
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.map((registration) => registration.unregister().catch(() => false)))
    }
  } catch {
    /* no worker to remove */
  }
}
