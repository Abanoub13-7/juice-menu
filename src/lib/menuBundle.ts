import { supabase } from './supabase'

/**
 * One read for the whole visitor menu.
 *
 * The menu page used to ask the database five separate times: the shop, the catalog, the
 * categories, the add-ons and the size labels. `get_menu_bundle(slug)` returns all five in
 * one object, so the first screen waits for one round trip instead of five.
 *
 * Every caller keeps its own read as the fallback: when the function is not there yet (an
 * older database) or the call fails, this resolves null and nothing changes for the visitor.
 */
export interface MenuBundle {
  shop: Record<string, unknown>
  catalog: Record<string, unknown>[]
  categories: Record<string, unknown>[]
  addons: Record<string, unknown>[]
  size_labels: { label_ar: string; label_en: string | null }[]
}

/** A null is cached too: without the function every caller would otherwise retry it. */
const cache = new Map<string, Promise<MenuBundle | null>>()

export function getMenuBundle(shopId: string): Promise<MenuBundle | null> {
  const cached = cache.get(shopId)
  if (cached) return cached
  const request = load(shopId)
  cache.set(shopId, request)
  return request
}

async function load(shopId: string): Promise<MenuBundle | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.rpc('get_menu_bundle', { p_slug: shopId })
    if (error || !data || typeof data !== 'object') return null
    const raw = data as Record<string, unknown>
    return {
      shop: raw.shop && typeof raw.shop === 'object' ? (raw.shop as Record<string, unknown>) : {},
      catalog: Array.isArray(raw.catalog) ? (raw.catalog as Record<string, unknown>[]) : [],
      categories: Array.isArray(raw.categories) ? (raw.categories as Record<string, unknown>[]) : [],
      addons: Array.isArray(raw.addons) ? (raw.addons as Record<string, unknown>[]) : [],
      size_labels: Array.isArray(raw.size_labels)
        ? (raw.size_labels as { label_ar: string; label_en: string | null }[])
        : [],
    }
  } catch {
    return null
  }
}

/** Drops the cached bundle so the next read is fresh (a tab that comes back to the front). */
export function clearMenuBundle(shopId?: string) {
  if (shopId) cache.delete(shopId)
  else cache.clear()
}
