import { supabase } from './supabase'
import { storeConfig, type StoreConfig } from '../config/store'
import { DEFAULT_SHOP_ID } from './shop'
import { getMenuBundle } from './menuBundle'
import { loadMenuSnapshot, saveMenuSnapshotShop } from './menuSnapshot'

/** One row of `get_shop_by_slug`: the shop's public details. */
export interface Shop {
  id: string
  name_ar: string
  name_en: string
  description: string | null
  /** English description, when the shop has one. Optional: older databases do not return it. */
  description_en?: string | null
  phone: string | null
  whatsapp: string | null
  address: string | null
  /** English address, when the shop has one. Optional: older databases do not return it. */
  address_en?: string | null
  map_url: string | null
  latitude: number | null
  longitude: number | null
  timezone: string | null
  currency: string | null
  currency_label: string | null
  /** The shop's own colour, or null for the built-in palette. */
  brand_color: string | null
  /** The shop's logo (transparent PNG/SVG/WebP), or null for the built-in logo. */
  logo_url: string | null
  /** The shop's cover image, or null for the built-in hero photo. */
  cover_url: string | null
  /** Colour tokens the admin set by hand. Empty or null = derive them from brand_color. */
  theme_overrides: Record<string, string> | null
}

export type ShopLookup =
  | { status: 'found'; shop: Shop }
  | { status: 'missing' }
  | { status: 'error' }

const cache = new Map<string, Shop>()

function asShop(data: unknown): Shop | null {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') return null
  const shop = row as Partial<Shop>
  if (typeof shop.id !== 'string' || typeof shop.name_ar !== 'string') return null
  // The English name is optional in the database. Requiring it here made every /s/<slug>
  // page of a shop without one render "المحل ده مش موجود" for a shop that exists.
  const nameEn = typeof shop.name_en === 'string' && shop.name_en.trim() ? shop.name_en : shop.name_ar
  return {
    id: shop.id,
    name_ar: shop.name_ar,
    name_en: nameEn,
    description: shop.description ?? null,
    description_en: typeof shop.description_en === 'string' && shop.description_en.trim() ? shop.description_en : null,
    phone: shop.phone ?? null,
    whatsapp: shop.whatsapp ?? null,
    address: shop.address ?? null,
    address_en: typeof shop.address_en === 'string' && shop.address_en.trim() ? shop.address_en : null,
    map_url: shop.map_url ?? null,
    latitude: shop.latitude ?? null,
    longitude: shop.longitude ?? null,
    timezone: shop.timezone ?? null,
    currency: shop.currency ?? null,
    currency_label: shop.currency_label ?? null,
    brand_color: shop.brand_color ?? null,
    logo_url: shop.logo_url ?? null,
    cover_url: shop.cover_url ?? null,
    theme_overrides: asOverrides(shop.theme_overrides),
  }
}

/** Only a plain object of string -> string is kept; anything else means "derive it". */
function asOverrides(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: Record<string, string> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'string') out[key] = raw
  }
  return Object.keys(out).length ? out : null
}

/** The built-in details of the original shop, used only when the lookup cannot reach the database. */
export function fallbackShop(): Shop {
  return {
    id: DEFAULT_SHOP_ID,
    name_ar: storeConfig.nameAr,
    name_en: storeConfig.nameEn,
    description: storeConfig.description,
    description_en: null,
    phone: storeConfig.phone,
    whatsapp: storeConfig.whatsapp ?? null,
    address: storeConfig.address,
    map_url: storeConfig.location.mapUrl,
    latitude: null,
    longitude: null,
    timezone: null,
    currency: null,
    currency_label: null,
    brand_color: null,
    logo_url: null,
    cover_url: null,
    theme_overrides: null,
  }
}

/** A read that never answers is the same as a read that failed: the copy on the phone is
 *  a better answer than a page that waits. supabase-js retries a dead request in the
 *  background, so "never answers" is the normal shape of no network, not an edge case. */
function within<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('shop read timed out')), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error) => { clearTimeout(timer); reject(error) },
    )
  })
}

export async function loadShop(slug: string): Promise<ShopLookup> {
  const hit = cache.get(slug)
  if (hit) return { status: 'found', shop: hit }
  // No database configured (local preview): only the built-in shop exists.
  if (!supabase) return slug === DEFAULT_SHOP_ID ? { status: 'found', shop: fallbackShop() } : { status: 'missing' }
  // With no connection there is nothing to ask: the copy on this phone is the answer,
  // and going to the network first only makes the screen wait for a request that cannot
  // succeed. That wait is what left the console on «جارٍ التحميل...» offline.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineCopy = loadMenuSnapshot(slug)?.shop
    if (offlineCopy) {
      cache.set(slug, offlineCopy)
      return { status: 'found', shop: offlineCopy }
    }
  }
  // A read that never answers and a read that rejects are the same thing to the page
  // waiting for a shop: nothing. Offline, supabase-js can hand the rejection straight up
  // instead of an error result, and that used to leave the console on «جارٍ التحميل...»
  // for good, with the copy it already had on the phone never read. Both shapes are
  // handled here, and both fall back to that copy.
  try {
    // The menu bundle carries the shop record too, so the first paint costs one request
    // instead of one here plus five on the menu. Null when the function is not installed.
    const bundle = await within(getMenuBundle(slug), 3500)
    const bundled = bundle ? asShop(bundle.shop) : null
    if (bundled) {
      cache.set(slug, bundled)
      saveMenuSnapshotShop(slug, bundled)
      return { status: 'found', shop: bundled }
    }
    const { data, error } = await within(
      supabase.rpc('get_shop_by_slug', { p_slug: slug }).then((answer) => answer),
      3500,
    )
    if (error) throw error
    const shop = asShop(data)
    if (!shop) return { status: 'missing' }
    cache.set(slug, shop)
    saveMenuSnapshotShop(slug, shop)
    return { status: 'found', shop }
  } catch {
    // A network or server problem is not "this shop does not exist". A shop this phone
    // has already opened keeps its real record, so its menu still opens with no
    // connection; without one, the original shop keeps its built-in details and the
    // others show a retry.
    const saved = loadMenuSnapshot(slug)?.shop
    if (saved) {
      cache.set(slug, saved)
      return { status: 'found', shop: saved }
    }
    return slug === DEFAULT_SHOP_ID ? { status: 'found', shop: fallbackShop() } : { status: 'error' }
  }
}

/** Builds the StoreConfig shape the info components already use, from the shop record. */
/** A framed OpenStreetMap view around the shop's pin, or Google's search frame without one. */
export function osmEmbed(latitude: number | null, longitude: number | null, mapQuery: string): string {
  const lat = Number(latitude)
  const lon = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) {
    return `https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`
  }
  const box = [lon - 0.006, lat - 0.003, lon + 0.006, lat + 0.003].map((n) => n.toFixed(4)).join('%2C')
  return `https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${lat.toFixed(5)}%2C${lon.toFixed(5)}`
}

export function shopToConfig(shop: Shop): StoreConfig {
  const isDefault = shop.id === DEFAULT_SHOP_ID
  const address = shop.address ?? ''
  const phone = shop.phone ?? ''
  const mapQuery = encodeURIComponent(address)
  const mapUrl = shop.map_url || `https://www.google.com/maps/search/?api=1&query=${mapQuery}`
  return {
    nameAr: shop.name_ar,
    nameEn: shop.name_en,
    description: shop.description || `المنيو الرقمي الرسمي لـ ${shop.name_en}`,
    descriptionEn: shop.description_en?.trim() || undefined,
    branchesHeading: isDefault ? storeConfig.branchesHeading : shop.name_ar,
    branchesHeadingEn: isDefault ? storeConfig.branchesHeadingEn : shop.name_en,
    phone,
    whatsapp: shop.whatsapp ?? undefined,
    address,
    addressEn: shop.address_en?.trim() || undefined,
    location: {
      latitude: shop.latitude ?? undefined,
      longitude: shop.longitude ?? undefined,
      mapUrl,
      // The shop's pin, drawn from its own coordinates. Google's `output=embed` frame is
      // refused on most phones now, which is what left this card blank, so the frame comes
      // from OpenStreetMap, which is meant to be embedded and needs no key.
      embedUrl: osmEmbed(shop.latitude, shop.longitude, mapQuery),
    },
    branches: [{ name: shop.name_ar, nameEn: shop.name_en, address, addressEn: shop.address_en?.trim() || undefined, phone, mapUrl }],
    social: isDefault ? storeConfig.social : undefined,
  }
}
