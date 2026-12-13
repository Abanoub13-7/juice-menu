/**
 * Ask the browser to keep this site's storage.
 *
 * Everything the console keeps for a returning owner - the session, the saved copies of
 * its screens, the worker's shell - sits in this origin's storage, and a browser treats
 * that storage as disposable until the site asks otherwise. On a phone that fills up,
 * the browser reclaims space by clearing a whole origin at once, so an owner can come
 * back days later to no session and no copies. `persist()` moves the origin out of that
 * eviction pool when the browser agrees.
 *
 * Asked once per page, and only after someone has signed in: a visitor reading a menu
 * has nothing worth keeping.
 */
let asked: Promise<boolean> | null = null

export function requestPersistentStorage(): Promise<boolean> {
  if (!asked) {
    asked = (async () => {
      try {
        if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
        if (navigator.storage.persisted && (await navigator.storage.persisted())) return true
        const granted = await navigator.storage.persist()
        // Said out loud so it can be read back from a real phone's console: a refusal is
        // the browser's answer, not a bug, and it is the one thing that decides whether
        // the copies below survive a full disk.
        console.info('[storage] persistent storage granted:', granted)
        return granted
      } catch {
        return false
      }
    })()
  }
  return asked
}
