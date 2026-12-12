/**
 * What the owner's console last saw, kept on the phone so a shop with no connection
 * still opens on the last thing it knew instead of an empty page or a login screen.
 *
 * Three rules hold this together, the same three the board's own copy follows:
 *  - one record per shop and per login, so a phone that changes hands never shows the
 *    other account's data;
 *  - it only carries what the screen already had: the catalog, the categories, the
 *    add-ons, the review queue. No customer, no token, nothing the page did not ask for;
 *  - it is always labelled where it is shown, with the time it was read, so a saved
 *    copy can never pass for the live one.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { clearEverything, getSnapshot, putSnapshot } from './offlineStore'
import { announceLiveAgain } from './liveNotice'

export type AdminSnapshotKind = 'menu' | 'review' | 'overview' | 'day' | 'archive' | 'tables' | 'delivery' | 'staff' | 'hub' | 'platform' | 'platform-shop' | 'platform-billing' | 'platform-subscriptions'

export interface AdminSnapshot<T> {
  at: number
  data: T
}

/** The last record read from IndexedDB this visit, so a page can restore it at once. */
const mirror = new Map<string, AdminSnapshot<unknown>>()

function mirrorKey(kind: AdminSnapshotKind, shopId: string, userId: string): string {
  return `${userId}::${shopId}::${kind}`
}

/** Called once per page: fills the mirror from IndexedDB before the screen asks for it. */
export async function preloadAdminSnapshot(kind: AdminSnapshotKind, shopId: string, userId: string): Promise<void> {
  const copy = await getSnapshot<unknown>(userId, shopId, kind)
  if (copy) mirror.set(mirrorKey(kind, shopId, userId), { at: copy.at, data: copy.data })
}

export function saveAdminSnapshot<T>(kind: AdminSnapshotKind, shopId: string, userId: string, data: T): void {
  const at = Date.now()
  mirror.set(mirrorKey(kind, shopId, userId), { at, data })
  // IndexedDB is where the copy lives: it holds a whole catalog and a page of orders
  // without running into localStorage's ceiling. A small synchronous record alongside it
  // is what lets a page that opens with no connection draw its copy on the first paint
  // instead of after an await. Both are keyed the same way and both go on sign-out.
  void putSnapshot(userId, shopId, kind, data)
  try {
    window.localStorage.setItem(`jm-admin:${kind}:${shopId}:${userId}`, JSON.stringify({ at, data }))
  } catch {
    /* a full phone loses the fast copy, never the durable one */
  }
}

export function loadAdminSnapshot<T>(kind: AdminSnapshotKind, shopId: string, userId: string): AdminSnapshot<T> | null {
  const held = mirror.get(mirrorKey(kind, shopId, userId))
  if (held && held.data !== undefined && held.data !== null) return held as AdminSnapshot<T>
  try {
    const raw = window.localStorage.getItem(`jm-admin:${kind}:${shopId}:${userId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AdminSnapshot<T>
    if (!parsed || typeof parsed.at !== 'number' || parsed.data === undefined || parsed.data === null) return null
    mirror.set(mirrorKey(kind, shopId, userId), parsed as AdminSnapshot<unknown>)
    return parsed
  } catch {
    return null
  }
}

/** Signing out of a phone someone else may pick up leaves none of the shop's data behind. */
export function clearAdminSnapshots(): void {
  mirror.clear()
  void clearEverything()
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith('jm-admin:')) window.localStorage.removeItem(key)
    }
  } catch {
    /* nothing stored, nothing to clear */
  }
}

/**
 * One console screen's saved copy, in the shape that screen already keeps.
 *
 * Every page calls `save` after a good read and `restore` when the read fails, so a
 * phone with no connection opens on the last figures it saw and says when they were
 * read. The copy belongs to the login that made it, and it is thrown away on sign-out.
 */
export function useAdminCopy<T>(kind: AdminSnapshotKind, shopId: string, userId: string | null) {
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  useEffect(() => {
    if (!userId) return
    void preloadAdminSnapshot(kind, shopId, userId)
  }, [kind, shopId, userId])

  // True between the copy being put on screen and the next good read. That is the exact
  // stretch the screen is not live, so the moment it ends is the moment to say so - said
  // from here rather than only from the banner leaving, because a page that swaps its
  // banner out on a re-render is a different path from one that flips a flag.
  const showingCopy = useRef(false)

  const save = useCallback((data: T) => {
    if (!userId) return
    saveAdminSnapshot(kind, shopId, userId, data)
    setOffline(false)
    setSavedAt(Date.now())
    if (showingCopy.current) {
      showingCopy.current = false
      announceLiveAgain()
    }
  }, [kind, shopId, userId])

  const restore = useCallback((): T | null => {
    if (!userId) return null
    const copy = loadAdminSnapshot<T>(kind, shopId, userId)
    if (!copy) return null
    showingCopy.current = true
    setOffline(true)
    setSavedAt(copy.at)
    return copy.data
  }, [kind, shopId, userId])

  return { offline, savedAt, save, restore }
}
