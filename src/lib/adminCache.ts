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
import { useCallback, useState } from 'react'

const PREFIX = 'jm-admin:'

export type AdminSnapshotKind = 'menu' | 'review' | 'overview' | 'day' | 'archive' | 'tables' | 'delivery' | 'staff' | 'hub'

export interface AdminSnapshot<T> {
  at: number
  data: T
}

function keyFor(kind: AdminSnapshotKind, shopId: string, userId: string): string {
  return `${PREFIX}${kind}:${shopId}:${userId}`
}

export function saveAdminSnapshot<T>(kind: AdminSnapshotKind, shopId: string, userId: string, data: T): void {
  try {
    window.localStorage.setItem(keyFor(kind, shopId, userId), JSON.stringify({ at: Date.now(), data }))
  } catch {
    /* a full phone loses the offline copy, never the live screen */
  }
}

export function loadAdminSnapshot<T>(kind: AdminSnapshotKind, shopId: string, userId: string): AdminSnapshot<T> | null {
  try {
    const raw = window.localStorage.getItem(keyFor(kind, shopId, userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as AdminSnapshot<T>
    if (!parsed || typeof parsed.at !== 'number' || parsed.data === undefined || parsed.data === null) return null
    return parsed
  } catch {
    return null
  }
}

/** Signing out of a phone someone else may pick up leaves none of the shop's data behind. */
export function clearAdminSnapshots(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key)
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

  const save = useCallback((data: T) => {
    if (!userId) return
    saveAdminSnapshot(kind, shopId, userId, data)
    setOffline(false)
    setSavedAt(Date.now())
  }, [kind, shopId, userId])

  const restore = useCallback((): T | null => {
    if (!userId) return null
    const copy = loadAdminSnapshot<T>(kind, shopId, userId)
    if (!copy) return null
    setOffline(true)
    setSavedAt(copy.at)
    return copy.data
  }, [kind, shopId, userId])

  return { offline, savedAt, save, restore }
}
