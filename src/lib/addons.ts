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
