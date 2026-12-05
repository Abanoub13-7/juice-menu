import { supabase } from './supabase'
import { getActiveShopId } from './shop'
import { getMenuBundle } from './menuBundle'

export interface MenuAddon {
  id: string
  name: string
  /** English draft from the panel; the page falls back to `name`. */
  nameEn?: string | null
  /** True once the owner has read and accepted the English line. */
  en_reviewed?: boolean | null
  price: number
  sort_order: number
}

export interface AdminMenuAddon extends MenuAddon {
  is_active: boolean
  en_reviewed?: boolean | null
}

export const DEFAULT_MENU_ADDONS: MenuAddon[] = [
  { id: 'honey', name: 'إضافة عسل', price: 10, sort_order: 10 },
  { id: 'smoothie', name: 'إضافة سموزي', price: 10, sort_order: 20 },
  { id: 'cream', name: 'إضافة قشطة', price: 15, sort_order: 30 },
  { id: 'nuts', name: 'إضافة مكسرات', price: 40, sort_order: 40 },
]

function mapAddon(row: Record<string, unknown>): MenuAddon {
  return {
    id: String(row.id),
    name: String(row.name),
    nameEn: row.name_en ? String(row.name_en) : null,
    en_reviewed: row.en_reviewed === undefined || row.en_reviewed === null ? false : Boolean(row.en_reviewed),
    price: Number(row.price),
    sort_order: Number(row.sort_order ?? 0),
  }
}

export async function saveAddonEnglish(input: { id: string; nameEn: string; reviewed: boolean }): Promise<void> {
  if (!supabase) throw new Error('تعذر حفظ الترجمة')
  const { error } = await supabase.rpc('admin_set_addon_english', {
    p_id: input.id,
    p_name_en: input.nameEn.trim() || null,
    p_en_reviewed: input.reviewed,
    p_shop_id: getActiveShopId(),
  })
  if (error) throw new Error(error.message)
}

export async function getMenuAddons(): Promise<MenuAddon[]> {
  if (!supabase) return DEFAULT_MENU_ADDONS
  const bundle = await getMenuBundle(getActiveShopId())
  if (bundle) return bundle.addons.map((row) => mapAddon(row))
  const { data, error } = await supabase.rpc('get_menu_addons', { p_shop_id: getActiveShopId() })
  if (error || !Array.isArray(data)) throw new Error(error?.message ?? 'تعذر تحميل الإضافات')
  return data.map((row: Record<string, unknown>) => mapAddon(row))
}

export async function getAdminMenuAddons(): Promise<AdminMenuAddon[]> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('get_menu_addons_admin', { p_shop_id: getActiveShopId() })
  if (error || !Array.isArray(data)) throw new Error(error?.message ?? 'تعذر تحميل الإضافات')
  return data.map((row: Record<string, unknown>) => ({ ...mapAddon(row), is_active: Boolean(row.is_active), en_reviewed: Boolean(row.en_reviewed) }))
}

export async function updateMenuAddon(addon: Pick<AdminMenuAddon, 'id' | 'name' | 'price' | 'is_active'>): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { error } = await supabase.rpc('admin_update_menu_addon', {
    p_id: addon.id, p_name: addon.name.trim(), p_price: addon.price, p_is_active: addon.is_active, p_shop_id: getActiveShopId(),
  })
  if (error) throw new Error(error.message)
}

/**
 * Which add-ons a product may offer.
 *
 * The owner can switch an add-on off for one product, or keep it but drop it from some sizes
 * (no add-ons on a jug, for instance). Only the rows he actually changed are stored, so a
 * product with no rule offers every add-on on every size.
 */
export interface ProductAddonRule {
  productId: string
  addonId: string
  /** False: the add-on is off for the whole product. */
  allowed: boolean
  /** Null: every size. Otherwise the only sizes that still offer it. */
  allowedSizes: string[] | null
}

/**
 * The size a rule and an order are really about.
 * He spells the same cup two ways: ص is L and ك is J. «السعر» is not a size at all, it is
 * what a single-price product carries instead, so it resolves to null.
 */
export function canonicalSize(label: string | null | undefined): string | null {
  const value = (label ?? '').trim()
  if (!value || value === 'السعر') return null
  if (value === 'ص') return 'L'
  if (value === 'ك') return 'J'
  return value
}

function mapProductAddon(row: Record<string, unknown>): ProductAddonRule {
  return {
    productId: String(row.product_id),
    addonId: String(row.addon_id),
    allowed: row.allowed !== false,
    allowedSizes: Array.isArray(row.allowed_sizes) ? (row.allowed_sizes as string[]) : null,
  }
}

/**
 * Everything the menu needs to know about add-ons for one shop, in one read:
 * the sizes that never get add-ons, the products switched off entirely, and the
 * per-product rows the owner changed. No row and no switch means "offered".
 */
export interface AddonRules {
  blockedSizes: string[]
  productsOff: string[]
  rules: ProductAddonRule[]
}

const NO_ADDON_RULES: AddonRules = { blockedSizes: [], productsOff: [], rules: [] }

export async function getMenuAddonRules(shopId: string): Promise<AddonRules> {
  if (!supabase) return NO_ADDON_RULES
  const { data, error } = await supabase.rpc('get_menu_addon_rules', { p_slug: shopId })
  if (error || !data || typeof data !== 'object') return NO_ADDON_RULES
  const raw = data as Record<string, unknown>
  return {
    blockedSizes: Array.isArray(raw.blocked_sizes) ? (raw.blocked_sizes as string[]) : [],
    productsOff: Array.isArray(raw.products_off) ? (raw.products_off as string[]) : [],
    rules: Array.isArray(raw.rules) ? (raw.rules as Record<string, unknown>[]).map(mapProductAddon) : [],
  }
}

/** The panel side of the two switches. */
export async function getAddonSettingsAdmin(): Promise<{ blockedSizes: string[]; productsOff: string[] }> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('get_addon_settings_admin', { p_shop_id: getActiveShopId() })
  if (error || !data || typeof data !== 'object') throw new Error(error?.message ?? 'تعذر تحميل إعدادات الإضافات')
  const raw = data as Record<string, unknown>
  return {
    blockedSizes: Array.isArray(raw.blocked_sizes) ? (raw.blocked_sizes as string[]) : [],
    productsOff: Array.isArray(raw.products_off) ? (raw.products_off as string[]) : [],
  }
}

export async function setAddonBlockedSizes(sizes: string[]): Promise<string[]> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('admin_set_addon_blocked_sizes', { p_sizes: sizes, p_shop_id: getActiveShopId() })
  if (error) throw new Error(error.message)
  return Array.isArray(data) ? (data as string[]) : []
}

export async function setProductAddonsOff(productId: string, off: boolean): Promise<boolean> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('admin_set_product_addons_off', {
    p_product_id: productId, p_off: off, p_shop_id: getActiveShopId(),
  })
  if (error) throw new Error(error.message)
  return Boolean(data)
}

export async function getAdminProductAddons(): Promise<ProductAddonRule[]> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('get_product_addons_admin', { p_shop_id: getActiveShopId() })
  if (error || !Array.isArray(data)) throw new Error(error?.message ?? 'تعذر تحميل إضافات المنتجات')
  return data.map((row: Record<string, unknown>) => mapProductAddon(row))
}

/** One save for a product: `{ addonId: [sizes that still offer it] }`, an empty list switches it off. */
export async function saveProductAddons(productId: string, allowed: Record<string, string[]>): Promise<number> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('admin_set_product_addons', {
    p_product_id: productId,
    p_allowed: allowed,
    p_shop_id: getActiveShopId(),
  })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

export async function createMenuAddon(input: { name: string; nameEn?: string; price: number }): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('admin_create_menu_addon', {
    p_shop_id: getActiveShopId(),
    p_name: input.name.trim(),
    p_price: input.price,
    p_sort_order: null,
    p_id: null,
  })
  if (error || typeof data !== 'string') throw new Error(error?.message ?? 'تعذر إضافة الإضافة')
  if (input.nameEn?.trim()) await saveAddonEnglish({ id: data, nameEn: input.nameEn, reviewed: true })
  return data
}

export async function deleteMenuAddon(id: string): Promise<number> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('admin_delete_menu_addon', { p_id: id, p_shop_id: getActiveShopId() })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}
