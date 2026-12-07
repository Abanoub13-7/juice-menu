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

/** The shop's own record, saved as soon as it is known, so its name, phone and colour
 *  are right on the offline page too. */
export function saveMenuSnapshotShop(shopId: string, shop: Shop): void {
  const current = read(shopId) ?? empty(Date.now())
  write(shopId, { ...current, shop })
}

/** The menu itself, saved after a successful read. */
export function saveMenuSnapshotMenu(
  shopId: string,
  input: { catalog: CatalogRow[]; categories: MenuCategory[]; sizeLabels: Record<string, string> },
): void {
  const current = read(shopId) ?? empty(Date.now())
  write(shopId, {
    ...current,
    at: Date.now(),
    catalog: input.catalog,
    categories: input.categories,
    sizeLabels: input.sizeLabels,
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
