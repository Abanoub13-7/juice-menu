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
const PREFIX = 'jm-admin:'

export type AdminSnapshotKind = 'menu' | 'review'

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
