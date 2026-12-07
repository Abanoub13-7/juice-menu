import { DEFAULT_SHOP_ID, getActiveShopId } from './shop'
import { TABLE_TOKEN_KEY } from './tableKeys'

/**
 * localStorage helpers that namespace every key with the active shop, so a
 * cart, a saved order or a "seen" list from one shop never shows up in another.
 *
 * A guest who scanned a table's card gets a second dimension: the card's own token.
 * That is what keeps two tables of the same shop apart, and what brings a guest back
 * to his own choices when he rescans the same card. A plain shop link has no token,
 * so it keeps the shop-wide key it always had.
 *
 * The original shop keeps its existing data: when the namespaced key is empty
 * the old un-namespaced key is read once as a fallback. Callers wrap these in
 * try/catch exactly like they did with window.localStorage.
 */
const TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Set by the menu page from the link it is showing. `undefined` means "not decided
 *  yet", and then the tab's remembered card is used instead, so a page reached from
 *  inside the app (the order page) is filed under the same table. */
let explicitToken: string | null | undefined = undefined

/** Files everything from here on under one table's card, or under the plain shop link
 *  when the token is null. Fires `jm-table-scope` when the answer changes, so the cart
 *  can swap to the right set of lines instead of writing one table's picks over another's. */
export function setStorageTableScope(token: string | null): void {
  const next = normalize(token)
  const before = tableScope()
  explicitToken = next
  if (before !== next) {
    try {
      window.dispatchEvent(new Event('jm-table-scope'))
    } catch {
      /* an old browser without events still reads the right key next load */
    }
  }
}

function normalize(token: string | null): string | null {
  return token && TOKEN_PATTERN.test(token) ? token.toLowerCase() : null
}

/** The card this page is showing. The link is read first and synchronously, so the very
 *  first read of the cart is already filed under the right table: a page opened from a
 *  card never starts on the plain link's cart and then copies it over the table's. */
function tableScope(): string | null {
  if (explicitToken !== undefined) return explicitToken
  try {
    const fromLink = normalize(new URLSearchParams(window.location.search).get('t'))
    if (fromLink) return fromLink
  } catch {
    /* a browser without URLSearchParams falls back to the remembered card */
  }
  try {
    return normalize(window.sessionStorage.getItem(TABLE_TOKEN_KEY))
  } catch {
    return null
  }
}

function scoped(base: string): string {
  const shop = getActiveShopId()
  const table = tableScope()
  return table ? `${base}::${shop}::${table}` : `${base}::${shop}`
}

export function scopedGet(base: string): string | null {
  const value = window.localStorage.getItem(scoped(base))
  if (value !== null) return value
  if (tableScope()) return null
  return getActiveShopId() === DEFAULT_SHOP_ID ? window.localStorage.getItem(base) : null
}

export function scopedSet(base: string, value: string): void {
  window.localStorage.setItem(scoped(base), value)
}

export function scopedRemove(base: string): void {
  window.localStorage.removeItem(scoped(base))
  if (!tableScope() && getActiveShopId() === DEFAULT_SHOP_ID) window.localStorage.removeItem(base)
}
