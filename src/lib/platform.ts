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

export type SubscriptionStatus = 'active' | 'suspended'

/** Why the state changed: the admin did it, a payment came in, or the nightly run suspended it. */
export type SubscriptionReason = 'manual' | 'payment' | 'auto_due'

export interface ShopSubscriptionState {
  shop_id: string
  status: SubscriptionStatus
  changed_at: string | null
  changed_by_email: string | null
  note: string | null
  due_on: string | null
  grace_days: number
  last_reason: SubscriptionReason | null
}

export interface SubscriptionEvent {
  status: SubscriptionStatus
  previous_status: SubscriptionStatus | null
  note: string | null
  changed_by_email: string | null
  changed_at: string
  reason: SubscriptionReason | null
  due_on: string | null
}

export interface MarkPaidResult {
  shop_id: string
  status: SubscriptionStatus
  previous_status: SubscriptionStatus | null
  previous_due_on: string | null
  paid_on: string
  due_on: string
  changed_by_email: string | null
}

/** The subscription state of every shop, for the dashboard. */
export async function shopSubscriptionStates(): Promise<ShopSubscriptionState[]> {
  const { data, error } = await client().rpc('platform_shop_subscription_state')
  if (error) throw error
  return (data ?? []) as ShopSubscriptionState[]
}

/** Turns a shop's subscription on or off. Platform admin only, enforced in the database. */
export async function setShopSubscription(
  shopId: string,
  status: SubscriptionStatus,
  note?: string | null,
): Promise<{ shop_id: string; status: SubscriptionStatus; previous_status: SubscriptionStatus | null; changed_at: string }> {
  const { data, error } = await client().rpc('platform_set_shop_subscription', {
    p_shop_id: shopId,
    p_status: status,
    p_note: note ?? null,
  })
  if (error) throw error
  return data as { shop_id: string; status: SubscriptionStatus; previous_status: SubscriptionStatus | null; changed_at: string }
}

/** Records a payment: reactivates the shop and moves the due date one month on. */
export async function markShopPaid(shopId: string): Promise<MarkPaidResult> {
  const { data, error } = await client().rpc('platform_mark_shop_paid', { p_shop_id: shopId })
  if (error) throw error
  return data as MarkPaidResult
}

/** Every change of one shop's state, newest first. */
export async function shopSubscriptionHistory(shopId: string): Promise<SubscriptionEvent[]> {
  const { data, error } = await client().rpc('platform_shop_subscription_history', { p_shop_id: shopId })
  if (error) throw error
  return (data ?? []) as SubscriptionEvent[]
}

/** A plain YYYY-MM-DD date, plus a number of days. No timezone maths. */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10)
}

/** A date column (YYYY-MM-DD) as day/month/year. */
export function dayMonth(day: string): string {
  const [year, month, date] = day.split('-')
  return `${Number(date)}/${Number(month)}/${year}`
}

/** Today in Cairo, so the app agrees with the nightly run about what is late. */
export function cairoToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/** Where a shop sits in its billing cycle. The due day and every grace day are still open. */
export type DuePhase = 'none' | 'upcoming' | 'due-today' | 'grace' | 'late'

export function duePhase(due: string | null, graceDays: number, today: string): DuePhase {
  if (!due) return 'none'
  if (today < due) return 'upcoming'
  if (today === due) return 'due-today'
  if (today <= addDays(due, Math.max(graceDays, 0))) return 'grace'
  return 'late'
}

export interface ShopBilling {
  shop_id: string
  status: SubscriptionStatus
  due_on: string | null
  grace_days: number
}

/** The billing state of the shop the staff board belongs to. Staff only, enforced in the database. */
/**
 * The shop's billing date is read on every console page, so the answer is kept
 * for half a minute: long enough that moving between pages costs nothing, short
 * enough that a payment recorded elsewhere shows up on its own.
 */
const billingAnswers = new Map<string, { at: number; answer: Promise<ShopBilling | null> }>()
const BILLING_FRESH_MS = 30_000

export function shopBilling(shopId: string): Promise<ShopBilling | null> {
  const kept = billingAnswers.get(shopId)
  if (kept && Date.now() - kept.at < BILLING_FRESH_MS) return kept.answer
  const answer = (async () => {
    const { data, error } = await client().rpc('get_shop_billing', { p_shop_id: shopId })
    if (error) return null
    return (data ?? null) as ShopBilling | null
  })().catch(() => null)
  billingAnswers.set(shopId, { at: Date.now(), answer })
  return answer
}

/** Forget the kept billing answer, for example right after a payment is recorded. */
export function forgetBillingAnswer(shopId?: string): void {
  if (shopId) billingAnswers.delete(shopId)
  else billingAnswers.clear()
}

export interface ShopSubscriptionSnapshot {
  shop_id: string
  subscription_status: SubscriptionStatus
  subscription_changed_at: string | null
  subscription_note: string | null
  is_active: boolean
}

/**
 * The state a customer page may read. Returns null when the function is not installed yet,
 * so a shop keeps working normally until the subscription feature is live.
 */
export async function shopSubscriptionBySlug(slug: string): Promise<ShopSubscriptionSnapshot | null> {
  const sb = supabase
  if (!sb) return null
  const { data, error } = await sb.rpc('get_shop_state_by_slug', { p_slug: slug })
  if (error) return null
  const row = (Array.isArray(data) ? data[0] : data) as ShopSubscriptionSnapshot | null
  if (!row || typeof row.subscription_status !== 'string') return null
  return row
}

/** One shop's look: its own colour, logo and cover. Null means the built-in design. */
export interface ShopThemeState {
  shop_id: string
  brand_color: string | null
  logo_url: string | null
  cover_url: string | null
  /** Colour tokens set by hand; null = every token follows brand_color. */
  theme_overrides?: Record<string, string> | null
}

/** Every shop's look, for the dashboard. Platform admin only, enforced in the database. */
export async function shopThemeStates(): Promise<ShopThemeState[]> {
  const { data, error } = await client().rpc('platform_shop_theme_state')
  if (error) throw error
  return (data ?? []) as ShopThemeState[]
}

/** Sets or clears a shop's colour, logo and cover in one call. Null clears that value. */
export async function setShopTheme(
  shopId: string,
  brandColor: string | null,
  logoUrl: string | null,
  coverUrl: string | null,
  themeOverrides: Record<string, string> | null = null,
): Promise<ShopThemeState> {
  const { data, error } = await client().rpc('platform_set_shop_theme', {
    p_shop_id: shopId,
    p_brand_color: brandColor,
    p_logo_url: logoUrl,
    p_cover_url: coverUrl,
    p_theme_overrides: themeOverrides,
  })
  if (error) throw error
  return data as ShopThemeState
}

const ASSET_BUCKET = 'shop-assets'

/**
 * Uploads a logo or a cover and returns its public URL. The name carries the time, so a
 * replaced image is never served from a cache, and that is also why the copy itself can
 * be cached for a year: the name changes when the picture does.
 */
export async function uploadShopAsset(shopId: string, kind: 'logo' | 'cover', file: File): Promise<string> {
  const sb = client()
  const extension = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
  const path = `${shopId}/${kind}-${Date.now()}.${extension}`
  const { error } = await sb.storage.from(ASSET_BUCKET).upload(path, file, {
    upsert: false,
    cacheControl: '31536000',
    contentType: file.type || undefined,
  })
  if (error) throw error
  const { data } = sb.storage.from(ASSET_BUCKET).getPublicUrl(path)
  return data.publicUrl
}

/**
 * Uploads a category image into the shop's own folder and returns its public URL.
 * The resized copy and the original go side by side; only the resized one is linked.
 */
export async function uploadCategoryImage(shopId: string, file: File, suffix = ''): Promise<string> {
  const sb = client()
  const extension = (file.name.split('.').pop() || 'webp').toLowerCase().replace(/[^a-z0-9]/g, '') || 'webp'
  const path = `${shopId}/category-${Date.now()}${suffix}.${extension}`
  const { error } = await sb.storage.from(ASSET_BUCKET).upload(path, file, {
    upsert: false,
    cacheControl: '31536000',
    contentType: file.type || undefined,
  })
  if (error) throw error
  const { data } = await sb.storage.from(ASSET_BUCKET).getPublicUrl(path)
  return data.publicUrl
}

/** Removes an uploaded file we no longer point at. Best effort: a leftover file is harmless. */
export async function deleteShopAsset(url: string | null): Promise<void> {
  if (!url) return
  const marker = `/${ASSET_BUCKET}/`
  const index = url.indexOf(marker)
  if (index === -1) return
  const path = decodeURIComponent(url.slice(index + marker.length).split('?')[0])
  if (!path) return
  try {
    await client().storage.from(ASSET_BUCKET).remove([path])
  } catch {
    // the new value is already saved; a stale file left in the bucket is not worth a failure
  }
}

/** One shop's own figures, for the platform dashboard. Null when the function is not installed. */
export interface PlatformShopStats {
  shop_id: string
  orders_total: number
  revenue_total: number
  orders_30d: number
  revenue_30d: number
  avg_order_30d: number
  first_order_at: string | null
  last_order_at: string | null
  by_status: Record<string, number>
  by_day: { day: string; orders: number; revenue: number }[]
  by_hour: { hour: number; orders: number }[]
  top_products: { product_id: string; name: string; quantity: number; revenue: number }[]
}

/**
 * The shop's lifetime and 30-day figures. A platform admin only read; when the function is
 * not installed yet this resolves null and the dashboard shows only what it already had.
 */
export async function platformShopStats(shopId: string): Promise<PlatformShopStats | null> {
  try {
    const { data, error } = await client().rpc('platform_shop_stats', { p_shop_id: shopId })
    if (error || !data || typeof data !== 'object') return null
    return data as PlatformShopStats
  } catch {
    return null
  }
}

export interface PlatformShopDetails {
  id: string
  name_ar: string
  name_en: string | null
  description: string | null
  description_en: string | null
  address: string | null
  address_en: string | null
  phone: string | null
  whatsapp: string | null
  map_url: string | null
  timezone: string
  currency: string
  currency_label: string
  latitude: number | null
  longitude: number | null
}

/** The editable fields of one shop, or null when the platform functions are not installed yet. */
export async function platformShopDetails(shopId: string): Promise<PlatformShopDetails | null> {
  try {
    const { data, error } = await client().rpc('platform_shop_details', { p_shop_id: shopId })
    if (error || !data || typeof data !== 'object') return null
    return data as PlatformShopDetails
  } catch {
    return null
  }
}

/** Writes only the keys given, and returns the shop's details after the write. Throws with the database message. */
export async function platformUpdateShop(shopId: string, patch: Record<string, string>): Promise<PlatformShopDetails | null> {
  const { data, error } = await client().rpc('platform_update_shop', { p_shop_id: shopId, p_patch: patch })
  if (error) throw new Error(error.message)
  if (!data || typeof data !== 'object') return null
  return data as PlatformShopDetails
}

/** The arrangement saved from the QR poster editor, or null when this shop has none yet. */
export async function platformShopPosterLayout(shopId: string): Promise<unknown> {
  try {
    const { data, error } = await client().rpc('platform_shop_poster_layout', { p_shop_id: shopId })
    if (error) return null
    return data ?? null
  } catch {
    return null
  }
}

/** Saves the arrangement from the QR poster editor. Throws with the database message. */
export async function platformSaveShopPosterLayout(shopId: string, layout: unknown): Promise<void> {
  const { error } = await client().rpc('platform_save_shop_poster_layout', { p_shop_id: shopId, p_layout: layout })
  if (error) throw new Error(error.message)
}
