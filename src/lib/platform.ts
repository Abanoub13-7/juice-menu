import { supabase } from './supabase'

/** One row of the platform_overview RPC. */
export interface PlatformShopRow {
  shop_id: string
  name_ar: string
  name_en: string
  owner_emails: string | null
  staff_count: number
  catalog_count: number
  orders_today: number
  revenue_today: number
  last_order_at: string | null
}

function client() {
  if (!supabase) throw new Error('no-supabase')
  return supabase
}

export async function platformOverview(): Promise<PlatformShopRow[]> {
  const { data, error } = await client().rpc('platform_overview')
  if (error) throw error
  return (data ?? []) as PlatformShopRow[]
}

/**
 * Live updates for the dashboard: the RPC does the counting, so an order event only
 * tells the page to refetch. Returns an unsubscribe function.
 */
export function subscribeToOrders(onChange: () => void): () => void {
  const sb = supabase
  if (!sb) return () => {}
  const channel = sb
    .channel('platform-dashboard-orders')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => onChange())
    .subscribe()
  return () => {
    void sb.removeChannel(channel)
  }
}

export interface ResetResult {
  email: string
  password: string
  password_notice: string
  sessions_revoked: boolean
  sessions_warning: string | null
}

/** Sets a new password for one account and ends its sessions. The old one is never shown. */
export async function resetAccountPassword(email: string): Promise<ResetResult> {
  const { data, error } = await client().functions.invoke('platform-reset-password', { body: { email } })
  if (error) throw error
  if (!data || typeof data.password !== 'string') throw new Error('reset_failed')
  return data as ResetResult
}

export interface ShopImpact {
  shop_id: string
  name_ar: string
  products: number
  categories: number
  addons: number
  staff: number
  orders: number
}

/** What would disappear with this shop. Read-only, shown before the delete. */
export async function shopImpact(shopId: string): Promise<ShopImpact> {
  const { data, error } = await client().rpc('platform_shop_impact', { p_shop_id: shopId })
  if (error) throw error
  const row = (data ?? [])[0]
  if (!row) throw new Error('shop_not_found')
  return row as ShopImpact
}

export interface ShopDeleteResult {
  shop_id: string
  name_ar: string
  deleted_products: number
  deleted_categories: number
  deleted_addons: number
  deleted_staff: number
  deleted_orders: number
  deleted_order_items: number
}

/**
 * Removes the shop and everything scoped to it in one transaction. The owner's
 * login survives; only the membership row goes.
 */
export async function deleteShop(shopId: string, confirm: string): Promise<ShopDeleteResult> {
  const { data, error } = await client().rpc('platform_delete_shop', { p_shop_id: shopId, p_confirm: confirm })
  if (error) throw error
  const row = (data ?? [])[0]
  if (!row) throw new Error('delete_failed')
  return row as ShopDeleteResult
}
