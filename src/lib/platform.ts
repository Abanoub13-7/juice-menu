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

export interface PlatformDailyPoint {
  day: string
  orders: number
  revenue: number
}

export interface PlatformStats {
  /** true when the figures came from platform_stats(); false when only today's numbers are available. */
  full: boolean
  generated_at: string
  shops: number
  shops_active: number
  shops_new_30d: number
  staff: number
  catalog_rows: number
  categories: number
  addons: number
  orders_today: number
  revenue_today: number
  orders_7d: number
  revenue_7d: number
  orders_30d: number
  revenue_30d: number
  orders_all: number
  revenue_all: number
  avg_order_30d: number
  last_order_at: string | null
  status_today: { new: number; preparing: number; ready: number; completed: number }
  daily: PlatformDailyPoint[]
  top_shop_30d: { shop_id: string; name_ar: string; orders: number } | null
}

/** Today's figures read from platform_overview, for when the stats function is not installed. */
async function todayOnlyStats(): Promise<PlatformStats> {
  const rows = await platformOverview()
  const sum = (pick: (row: PlatformShopRow) => number) =>
    rows.reduce((total, row) => total + Number(pick(row) ?? 0), 0)
  const stamps = rows
    .map((row) => row.last_order_at)
    .filter((value): value is string => Boolean(value))
    .sort()
  return {
    full: false,
    generated_at: new Date().toISOString(),
    shops: rows.length,
    shops_active: 0,
    shops_new_30d: 0,
    staff: sum((row) => row.staff_count),
    catalog_rows: sum((row) => row.catalog_count),
    categories: 0,
    addons: 0,
    orders_today: sum((row) => row.orders_today),
    revenue_today: sum((row) => row.revenue_today),
    orders_7d: 0,
    revenue_7d: 0,
    orders_30d: 0,
    revenue_30d: 0,
    orders_all: 0,
    revenue_all: 0,
    avg_order_30d: 0,
    last_order_at: stamps.length > 0 ? stamps[stamps.length - 1] : null,
    status_today: { new: 0, preparing: 0, ready: 0, completed: 0 },
    daily: [],
    top_shop_30d: null,
  }
}

export async function platformStats(): Promise<PlatformStats> {
  const { data, error } = await client().rpc('platform_stats')
  if (!error && data) return { ...(data as PlatformStats), full: true }
  return todayOnlyStats()
}
