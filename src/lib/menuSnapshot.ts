import type { CatalogRow, MenuCategory } from './catalog'
import type { Shop } from './shopRecord'

/**
 * The menu as this phone last saw it, kept so a guest who scans a table's card with no
 * connection still gets the shop's real menu instead of an empty page.
 *
 * Three rules hold this together:
 *  - one record per shop, so a phone that has visited two shops never shows one shop's
 *    prices under the other's name;
 *  - it carries only what the menu page already had on screen: the shop record, the
 *    catalog rows, the category names and the cup-size labels. No order, no customer,
 *    nothing about anybody;
 *  - it is always labelled where it is shown: the page says the menu is a saved copy
 *    from the last visit, so it can never pass for the live one.
 */
const PREFIX = 'jm-menu:'

export interface MenuSnapshot {
  /** When the menu was last read from the database. */
  at: number
  shop: Shop | null
  catalog: CatalogRow[]
  categories: MenuCategory[]
  sizeLabels: Record<string, string>
}

function keyFor(shopId: string): string {
  return `${PREFIX}${shopId}`
}

function read(shopId: string): MenuSnapshot | null {
  try {
    const raw = window.localStorage.getItem(keyFor(shopId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MenuSnapshot>
    if (!parsed || typeof parsed.at !== 'number') return null
    return {
      at: parsed.at,
      shop: parsed.shop && typeof parsed.shop === 'object' ? (parsed.shop as Shop) : null,
      catalog: Array.isArray(parsed.catalog) ? (parsed.catalog as CatalogRow[]) : [],
      categories: Array.isArray(parsed.categories) ? (parsed.categories as MenuCategory[]) : [],
      sizeLabels: parsed.sizeLabels && typeof parsed.sizeLabels === 'object' ? (parsed.sizeLabels as Record<string, string>) : {},
    }
  } catch {
    return null
  }
}

function write(shopId: string, next: MenuSnapshot): void {
  try {
    window.localStorage.setItem(keyFor(shopId), JSON.stringify(next))
  } catch {
    /* a phone with no room loses the offline copy, never the live menu */
  }
}

function empty(at: number): MenuSnapshot {
  return { at, shop: null, catalog: [], categories: [], sizeLabels: {} }
}

/**
 * Runs a save once the browser is idle.
 *
 * A full menu copy is a few hundred kilobytes of JSON: reading it, merging and writing
 * it back is main-thread work, and doing it while the first screen is still settling is
 * work the guest feels as a stutter. Nothing reads this copy before the next visit, so
 * it can wait for a quiet moment. If the tab closes first, the copy is simply older.
 */
function soon(task: () => void): void {
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
  if (typeof idle === 'function') idle(task, { timeout: 2000 })
  else window.setTimeout(task, 200)
}

/** The shop's own record, saved as soon as it is known, so its name, phone and colour
 *  are right on the offline page too. */
export function saveMenuSnapshotShop(shopId: string, shop: Shop): void {
  soon(() => {
    const current = read(shopId)
    // The record is usually the same one this phone already has: rewriting it would mean
    // re-serialising the whole menu behind it for nothing.
    if (current?.shop && JSON.stringify(current.shop) === JSON.stringify(shop)) return
    write(shopId, { ...(current ?? empty(Date.now())), shop })
  })
}

/** The menu itself, saved after a successful read. */
export function saveMenuSnapshotMenu(
  shopId: string,
  input: { catalog: CatalogRow[]; categories: MenuCategory[]; sizeLabels: Record<string, string> },
): void {
  soon(() => {
    const current = read(shopId) ?? empty(Date.now())
    write(shopId, {
      ...current,
      at: Date.now(),
      catalog: input.catalog,
      categories: input.categories,
      sizeLabels: input.sizeLabels,
    })
  })
}

export function loadMenuSnapshot(shopId: string): MenuSnapshot | null {
  return read(shopId)
}

/** Only used by a test or a hard reset; the menu replaces its own copy on every read. */
export function clearMenuSnapshots(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key)
    }
  } catch {
    /* nothing stored, nothing to clear */
  }
}
