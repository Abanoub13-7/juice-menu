import { DEFAULT_SHOP_ID, getActiveShopId } from './shop'

/**
 * localStorage helpers that namespace every key with the active shop, so a
 * cart, a saved order or a "seen" list from one shop never shows up in another.
 *
 * The original shop keeps its existing data: when the namespaced key is empty
 * the old un-namespaced key is read once as a fallback. Callers wrap these in
 * try/catch exactly like they did with window.localStorage.
 */
function scoped(base: string): string {
  return `${base}::${getActiveShopId()}`
}

export function scopedGet(base: string): string | null {
  const value = window.localStorage.getItem(scoped(base))
  if (value !== null) return value
  return getActiveShopId() === DEFAULT_SHOP_ID ? window.localStorage.getItem(base) : null
}

export function scopedSet(base: string, value: string): void {
  window.localStorage.setItem(scoped(base), value)
}

export function scopedRemove(base: string): void {
  window.localStorage.removeItem(scoped(base))
  if (getActiveShopId() === DEFAULT_SHOP_ID) window.localStorage.removeItem(base)
}
