/**
 * What the console and the platform keep on the phone, in IndexedDB.
 *
 * The shop's own data is bigger than localStorage is comfortable with once a menu, a
 * catalog of prices and a few pages of orders are saved, and it is structured rather
 * than a handful of strings. IndexedDB holds it properly.
 *
 * Three rules, the same ones the board has always followed:
 *  - one record per signed-in account, per shop, per screen. A different account that
 *    signs in on the same phone cannot read another account's records, and one shop's
 *    console never shows another shop's data;
 *  - everything is dropped on sign-out;
 *  - a record always carries the moment it was read, so a saved copy can be labelled
 *    instead of passing for live data.
 *
 * Nothing here ever holds a session, a token, or a customer's order link. It holds what
 * the screen had already drawn.
 */

const DB_NAME = 'juice-menu-offline'
const STORE = 'snapshots'
const VERSION = 1

export type SnapshotKind = string

interface Record {
  key: string
  userId: string
  shopId: string
  kind: SnapshotKind
  at: number
  data: unknown
}

/** A phone that refuses IndexedDB (private mode, a locked-down browser) still gets a
 *  copy for this visit: worse than a database, better than a dead page. */
const memory = new Map<string, Record>()

function keyFor(userId: string, shopId: string, kind: SnapshotKind): string {
  return `${userId}::${shopId}::${kind}`
}

let opening: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (opening) return opening
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const request = indexedDB.open(DB_NAME, VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'key' })
          store.createIndex('byUser', 'userId', { unique: false })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

function tx(db: IDBDatabase, mode: IDBTransactionMode): IDBObjectStore {
  return db.transaction(STORE, mode).objectStore(STORE)
}

export async function putSnapshot(userId: string, shopId: string, kind: SnapshotKind, data: unknown): Promise<void> {
  const record: Record = { key: keyFor(userId, shopId, kind), userId, shopId, kind, at: Date.now(), data }
  memory.set(record.key, record)
  const db = await openDb()
  if (!db) return
  try {
    await new Promise<void>((resolve) => {
      const request = tx(db, 'readwrite').put(record)
      request.onsuccess = () => resolve()
      request.onerror = () => resolve()
    })
  } catch {
    /* the memory copy still serves this visit */
  }
}

export async function getSnapshot<T>(userId: string, shopId: string, kind: SnapshotKind): Promise<{ at: number; data: T } | null> {
  const db = await openDb()
  if (db) {
    try {
      const record = await new Promise<Record | null>((resolve) => {
        const request = tx(db, 'readonly').get(keyFor(userId, shopId, kind))
        request.onsuccess = () => resolve((request.result as Record | undefined) ?? null)
        request.onerror = () => resolve(null)
      })
      if (record && record.userId === userId && record.shopId === shopId && typeof record.at === 'number') {
        memory.set(record.key, record)
        return { at: record.at, data: record.data as T }
      }
    } catch {
      /* fall through to the memory copy */
    }
  }
  const held = memory.get(keyFor(userId, shopId, kind))
  return held ? { at: held.at, data: held.data as T } : null
}

/** Deletes one saved copy: what an expired record gets on the next open. */
export async function deleteSnapshot(userId: string, shopId: string, kind: SnapshotKind): Promise<void> {
  const key = keyFor(userId, shopId, kind)
  memory.delete(key)
  const db = await openDb()
  if (!db) return
  try {
    await new Promise<void>((resolve) => {
      const request = tx(db, 'readwrite').delete(key)
      request.onsuccess = () => resolve()
      request.onerror = () => resolve()
    })
  } catch {
    /* the memory copy is already gone */
  }
}

/** Every record this account left on the phone. */
export async function clearAccount(userId: string): Promise<void> {
  for (const key of Array.from(memory.keys())) if (key.startsWith(`${userId}::`)) memory.delete(key)
  const db = await openDb()
  if (!db) return
  try {
    await new Promise<void>((resolve) => {
      const store = tx(db, 'readwrite')
      const cursorRequest = store.index('byUser').openCursor(IDBKeyRange.only(userId))
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (!cursor) return resolve()
        cursor.delete()
        cursor.continue()
      }
      cursorRequest.onerror = () => resolve()
    })
  } catch {
    /* the memory copy is already gone */
  }
}

/** Signing out on a phone someone else may pick up leaves nothing behind. */
export async function clearEverything(): Promise<void> {
  memory.clear()
  const db = await openDb()
  if (!db) return
  try {
    await new Promise<void>((resolve) => {
      const request = tx(db, 'readwrite').clear()
      request.onsuccess = () => resolve()
      request.onerror = () => resolve()
    })
  } catch {
    /* nothing stored, nothing to clear */
  }
}

/**
 * The newest record this account left for one screen, whichever shop it came from.
 *
 * The console's fallback needs a saved copy without knowing the shop's id: a cold open
 * of a console address has the shop's slug in it, not its uuid, and a page that cannot
 * even load its own code has no way to ask. The account is the only thing that can be
 * read in that moment, so the copy is found by account and screen and the newest one
 * wins. One account on one phone is one owner's console, so that is the right copy.
 */
export async function getLatestSnapshot<T>(userId: string, kind: SnapshotKind): Promise<{ at: number; shopId: string; data: T } | null> {
  const found: Record[] = []
  const db = await openDb()
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const cursorRequest = tx(db, 'readonly').index('byUser').openCursor(IDBKeyRange.only(userId))
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result
          if (!cursor) return resolve()
          const record = cursor.value as Record
          if (record && record.kind === kind && typeof record.at === 'number') found.push(record)
          cursor.continue()
        }
        cursorRequest.onerror = () => resolve()
      })
    } catch {
      /* fall through to the memory copy */
    }
  }
  for (const record of memory.values()) {
    if (record.userId === userId && record.kind === kind && typeof record.at === 'number') found.push(record)
  }
  if (!found.length) return null
  const best = found.reduce((newest, record) => (record.at > newest.at ? record : newest))
  return { at: best.at, shopId: best.shopId, data: best.data as T }
}
