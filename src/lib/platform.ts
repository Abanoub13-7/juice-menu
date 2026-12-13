import { supabase } from './supabase'
import { COVER_IMAGE_MAX_SIDE, LOGO_IMAGE_MAX_SIDE, resizeToWebp } from './imageResize'
import { TwoStepError, isTwoStepRequired } from './security'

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

/** One place that turns the guard's refusal into the sentence the console shows. */
function fail(error: unknown): never {
  if (isTwoStepRequired(error)) throw new TwoStepError()
  throw error
}

export async function platformOverview(): Promise<PlatformShopRow[]> {
  const { data, error } = await client().rpc('platform_overview')
  if (error) fail(error)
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
  if (error) fail(error)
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
  if (error) fail(error)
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
  if (error) fail(error)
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

/** active: paid and running. expired: the period ran out but the shop still works, because
 *  switching a shop off is the platform owner's decision. suspended: closed by hand. */
export type SubscriptionStatus = 'active' | 'expired' | 'suspended'

/** Why the state changed: the admin did it, a payment came in, or the nightly run marked it expired. */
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
  /** The plan of the last confirmed payment, when there is one. */
  plan_code: string | null
  plan_name_ar: string | null
  amount_egp: number | null
  /** The request the shop owner sent and is still waiting on, if any. */
  pending_payment_id: number | null
  pending_plan_code: string | null
  pending_amount_egp: number | null
}

export interface SubscriptionEvent {
  status: SubscriptionStatus
  previous_status: SubscriptionStatus | null
  note: string | null
  changed_by_email: string | null
  changed_at: string
  reason: SubscriptionReason | null
  kind: PlanAction | null
  due_on: string | null
  plan_code: string | null
  plan_name_ar: string | null
  amount_egp: number | null
  payment_id: number | null
}

export interface MarkPaidResult {
  shop_id: string
  status: SubscriptionStatus
  previous_status: SubscriptionStatus | null
  previous_due_on: string | null
  plan_code: string
  plan_name_ar: string
  amount_egp: number
  paid_on: string
  due_on: string
  payment_id: number
  changed_by_email: string | null
}

/** The subscription state of every shop, for the dashboard. */
export async function shopSubscriptionStates(): Promise<ShopSubscriptionState[]> {
  const { data, error } = await client().rpc('platform_shop_subscription_state')
  if (error) fail(error)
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
  if (error) fail(error)
  return data as { shop_id: string; status: SubscriptionStatus; previous_status: SubscriptionStatus | null; changed_at: string }
}

/**
 * Records a payment: reactivates the shop and starts the new period on the day it was paid —
 * one month for the monthly plan, a full year on the same day for the yearly one. Without a
 * plan it uses the shop's open request, then the plan of its last payment, then monthly.
 */
export async function markShopPaid(shopId: string, planCode?: string | null): Promise<MarkPaidResult> {
  const { data, error } = await client().rpc('platform_mark_shop_paid', {
    p_shop_id: shopId,
    p_plan_code: planCode ?? null,
  })
  if (error) fail(error)
  forgetBillingAnswer(shopId)
  return data as MarkPaidResult
}

/** Every change of one shop's state, newest first. */
export async function shopSubscriptionHistory(shopId: string): Promise<SubscriptionEvent[]> {
  const { data, error } = await client().rpc('platform_shop_subscription_history', { p_shop_id: shopId })
  if (error) fail(error)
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

const MONTHS_AR = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']

/**
 * A date column (YYYY-MM-DD) with the month named: 2027-01-12 reads «12 يناير 2027».
 * day/month/year is read the American way by anyone who did not grow up with it, and a
 * monthly plan that ends 12/1/2027 looks like a plan that runs to December.
 */
export function dayMonthLong(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  const name = MONTHS_AR[(month || 1) - 1] ?? ''
  return `${date} ${name} ${year}`.replace(/\s+/g, ' ').trim()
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

/**
 * What a visitor's page may know about a shop's subscription: whether it is open and
 * why it is not. The platform's internal note and the moment the status changed are
 * not part of the answer any more - get_shop_state_by_slug stopped returning them, so
 * typing another shop's id into the page tells a stranger nothing about its billing.
 */
export interface ShopSubscriptionSnapshot {
  shop_id: string
  subscription_status: SubscriptionStatus
  is_active: boolean
  /** Whether the shop has a confirmed plan at all. Absent until the database sends it. */
  has_plan?: boolean
  /** The one answer to "may a customer see this shop". Absent until the database sends it. */
  serving?: boolean
  /** serving, trial, no_plan, expired, suspended or missing. Absent until the database sends it. */
  serving_state?: string | null
  /** The day this shop's trial ends. Null when it is not on a trial. */
  trial_until?: string | null
}

/**
 * Days left in a shop's trial, counted in Cairo days, or null when it is not on a trial.
 * 0 means today is the last day.
 */
export function trialDaysLeft(snapshot: ShopSubscriptionSnapshot | null): number | null {
  const until = snapshot?.trial_until
  // The trial is only a trial while the database says so. A shop on a live plan has no
  // trial date at all, and a date left behind by an older server must not draw a label.
  if (!until || snapshot?.serving_state !== 'trial') return null
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
  const days = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  return days > 0 ? days : 0
}

/**
 * The state a customer page may read. Returns null when the function is not installed yet,
 * so a shop keeps working normally until the subscription feature is live.
 */
export async function shopSubscriptionBySlug(slug: string): Promise<ShopSubscriptionSnapshot | null> {
  const sb = supabase
  if (!sb) return null
  // No connection: do not queue a read that cannot answer. The caller keeps the last
  // answer it had, which is the whole point of keeping one.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null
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
  if (error) fail(error)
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
  if (error) fail(error)
  return data as ShopThemeState
}

const ASSET_BUCKET = 'shop-assets'
/** Private: the transfer confirmation that comes with a subscription request. */
const PROOF_BUCKET = 'subscription-proofs'

/**
 * Uploads a logo or a cover and returns its public URL. The name carries the time, so a
 * replaced image is never served from a cache, and that is also why the copy itself can
 * be cached for a year: the name changes when the picture does.
 *
 * The picture is shrunk and re-encoded here, not in the screen that picked it, so every
 * caller gets a small file: the menu draws the cover in a strip a few hundred pixels tall
 * and the logo at 32-56 px, and an untouched camera photo there is most of the page's
 * weight for a guest on a phone. The file as it came in is uploaded first, next to the
 * small copy, so the original is never destroyed; only the small one is linked. A file
 * the browser cannot decode goes up as it came.
 */
export async function uploadShopAsset(shopId: string, kind: 'logo' | 'cover', file: File): Promise<string> {
  const sb = client()

  // Keep what he picked: a compressed picture is what the page loads, but the original
  // stays in the shop's folder and can always be gone back to.
  try {
    const rawExtension = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
    await sb.storage.from(ASSET_BUCKET).upload(`${shopId}/${kind}-orig-${Date.now()}.${rawExtension}`, file, {
      upsert: false,
      cacheControl: '31536000',
      contentType: file.type || undefined,
    })
  } catch {
    // A full or slow upload of the original must not stop the small copy from landing.
  }

  let upload = file
  try {
    const maxSide = kind === 'logo' ? LOGO_IMAGE_MAX_SIDE : COVER_IMAGE_MAX_SIDE
    upload = (await resizeToWebp(file, maxSide, kind === 'logo' ? 0.9 : 0.82)).file
  } catch {
    upload = file
  }

  const extension = (upload.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
  const path = `${shopId}/${kind}-${Date.now()}.${extension}`
  const { error } = await sb.storage.from(ASSET_BUCKET).upload(path, upload, {
    upsert: false,
    cacheControl: '31536000',
    contentType: upload.type || undefined,
  })
  if (error) fail(error)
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
  if (error) fail(error)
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

/**
 * Uploads the transfer confirmation into the shop's own folder of a private bucket and
 * returns its path. Nothing here is public: the path is stored on the payment row and a
 * file is only ever opened through a short-lived signed link.
 */
export async function uploadSubscriptionProof(shopId: string, file: File): Promise<string> {
  const extension = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const path = `${shopId}/transfer-${Date.now()}.${extension}`
  const { error } = await client().storage.from(PROOF_BUCKET).upload(path, file, {
    upsert: false,
    contentType: file.type || undefined,
  })
  if (error) fail(error)
  return path
}

/** A ten-minute link to one proof. The bucket's rules decide who gets one at all. */
export async function subscriptionProofUrl(path: string | null | undefined, seconds = 600): Promise<string | null> {
  if (!path) return null
  const { data, error } = await client().storage.from(PROOF_BUCKET).createSignedUrl(path, seconds)
  if (error) throw new Error(error.message)
  return data?.signedUrl ?? null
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

/**
 * What the shop is doing at this moment: the tables that are open, the orders in flight,
 * who is at the console, and the facts a fault check needs (menu, delivery, push, captcha).
 */
export interface PlatformShopLive {
  shop_id: string
  generated_at: string
  shop: { is_active: boolean; delivery_enabled: boolean; delivery_areas: number; delivery_minimum: number | null }
  orders: {
    in_flight: number
    new: number
    preparing: number
    ready: number
    oldest_new_minutes: number | null
    oldest_in_flight_minutes: number | null
    last_order_at: string | null
    today: number
    last_24h: number
    settled_7d: number
  }
  tables: { total: number; open: number; oldest_open_hours: number | null; open_numbers: number[] }
  staff: { email: string; role: string; last_seen: string | null; last_action_at: string | null; actions_7d: number }[]
  push: { active: number; dead: number; last_seen: string | null }
  menu: { products: number; categories: number }
  captcha_configured: boolean
  payment_channels: number
  alerts_open: number
}

/** The live view of one shop. Null when the function is not installed, so the page still opens. */
export async function platformShopLive(shopId: string): Promise<PlatformShopLive | null> {
  try {
    const { data, error } = await client().rpc('platform_shop_live', { p_shop_id: shopId })
    if (error || !data || typeof data !== 'object') return null
    return data as PlatformShopLive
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

/* ------------------------------------------------------------------ *
 * The plans, where the shop owner pays, and the payment he sends us.
 * Every price here is read from the database, so the platform owner
 * changes a plan from the platform page and no deploy is needed.
 * ------------------------------------------------------------------ */

/** One plan as stored: the price the shop owner pays, and the old price it is compared to. */
export interface SubscriptionPlan {
  code: string
  name_ar: string
  name_en?: string | null
  months: number
  price_egp: number
  list_price_egp: number | null
  offer_note_ar: string | null
  /** True for the plan the shop is on right now. */
  current?: boolean
  /** What asking for this plan means for this shop today. */
  action?: PlanAction
  /** Days left on the current plan, carried onto the end of a change of plan. */
  carried_days?: number
  /** The period this plan would cover if the shop asked for it now. */
  period_start?: string | null
  period_end?: string | null
  is_active: boolean
  /** What the plan includes, one line each. Empty when the platform owner clears it. */
  features_ar?: string[] | null
  sort_order?: number
  updated_at?: string
  updated_by_email?: string | null
}

/** One way to pay. A method with no account yet is shown as not set up, never as a blank. */
export interface PaymentChannel {
  method: string
  label_ar: string
  account: string | null
  holder: string | null
  note_ar: string | null
  is_active?: boolean
}

export type RequestStatus = 'pending' | 'confirmed' | 'rejected' | 'canceled'

/**
 * What a payment is for: a first plan, a renewal of the plan the shop is on, or a
 * move to the other one. Stored on the payment row, so the log can say which it was.
 */
export type PlanAction = 'new' | 'renewal' | 'upgrade' | 'downgrade'

export const PLAN_ACTION_LABEL: Record<PlanAction, string> = {
  new: 'باقة جديدة',
  renewal: 'تجديد',
  upgrade: 'ترقية',
  downgrade: 'تغيير باقة',
}

/** A payment the shop owner says he made, and what the platform owner did with it. */
export interface SubscriptionRequest {
  id: number
  plan_code: string
  plan_name_ar: string
  amount_egp: number
  currency?: string
  months: number
  status: RequestStatus
  kind?: PlanAction
  carried_days?: number
  period_start?: string | null
  method: string | null
  reference?: string | null
  note: string | null
  /** Where the transfer confirmation lives, in the private bucket. */
  proof_path?: string | null
  requested_at: string
  decided_at?: string | null
  paid_on?: string | null
  period_end?: string | null
}

/** Everything the shop owner's subscription page shows, in one call. */
export interface BillingOverview {
  shop_id: string
  shop_name: string
  status: SubscriptionStatus
  due_on: string | null
  days_left: number | null
  grace_days: number
  /** The plan of the last confirmed payment, or null when the shop never had one. */
  current_plan_code: string | null
  /** Renewal opens this many days before the end date, and stays open after it. */
  renewal_window_days: number
  renewal_opens_on: string | null
  renewal_open: boolean
  plan: {
    code: string
    name_ar: string
    amount_egp: number
    currency?: string
    months: number
    period_start: string | null
    period_end: string | null
  } | null
  /** EGP today; the currency travels with every payment row so a gateway can write another. */
  currency?: string
  pending: {
    id: number
    plan_code: string
    plan_name_ar: string
    amount_egp: number
    currency?: string
    months: number
    method: string | null
    reference: string | null
    note: string | null
    status: RequestStatus
    proof_path?: string | null
    requested_at: string
  } | null
  plans: SubscriptionPlan[]
  channels: PaymentChannel[]
  requests: SubscriptionRequest[]
  events: SubscriptionEvent[]
}

export interface PendingPayment {
  payment_id: number
  shop_id: string
  shop_name: string
  plan_code: string
  plan_name_ar: string
  amount_egp: number
  months: number
  kind: PlanAction
  previous_plan_code: string | null
  carried_days: number
  period_start: string | null
  period_end: string | null
  method: string | null
  reference: string | null
  note: string | null
  proof_path: string | null
  requested_at: string
  requested_by_email: string | null
}

/** The shop owner's own view: state, plans, where to pay, his open request and his log. */
export async function shopBillingOverview(shopId: string): Promise<BillingOverview | null> {
  const { data, error } = await client().rpc('shop_billing_overview', { p_shop_id: shopId })
  if (error) throw new Error(error.message)
  return (data ?? null) as BillingOverview | null
}

/** The shop owner asks to renew. The price comes from the plan row, never from the page. */
export async function requestSubscription(
  shopId: string,
  planCode: string,
  method: string | null | undefined,
  reference: string | null | undefined,
  note: string | null | undefined,
  proofPath: string,
): Promise<{
  payment_id: number
  plan_code: string
  amount_egp: number
  months: number
  kind: PlanAction
  carried_days: number
  period_start: string
  period_end: string
  proof_path: string
}> {
  const { data, error } = await client().rpc('shop_request_subscription', {
    p_shop_id: shopId,
    p_plan_code: planCode,
    p_proof_path: proofPath,
    p_method: method ?? null,
    p_reference: reference ?? null,
    p_note: note ?? null,
  })
  if (error) throw new Error(error.message)
  return data as {
    payment_id: number
    plan_code: string
    amount_egp: number
    months: number
    kind: PlanAction
    carried_days: number
    period_start: string
    period_end: string
    proof_path: string
  }
}

/** The shop owner withdraws his open request before the platform owner decides on it. */
export async function cancelSubscriptionRequest(paymentId: number): Promise<void> {
  const { error } = await client().rpc('shop_cancel_subscription_request', { p_payment_id: paymentId })
  if (error) throw new Error(error.message)
}

/** The renewal window and the rest of the platform owner's subscription settings. */
export interface BillingSettings {
  renewal_window_days: number
  updated_at?: string | null
  updated_by_email?: string | null
}

export async function subscriptionSettings(): Promise<BillingSettings> {
  const { data, error } = await client().rpc('platform_subscription_settings')
  if (error) throw new Error(error.message)
  return (data ?? { renewal_window_days: 14 }) as BillingSettings
}

export async function saveSubscriptionSettings(renewalWindowDays: number): Promise<BillingSettings> {
  const { data, error } = await client().rpc('platform_save_subscription_settings', {
    p_renewal_window_days: renewalWindowDays,
  })
  if (error) throw new Error(error.message)
  return (data ?? { renewal_window_days: renewalWindowDays }) as BillingSettings
}

/** Every plan as stored, for the platform editor. */
export async function subscriptionPlans(): Promise<SubscriptionPlan[]> {
  const { data, error } = await client().rpc('platform_subscription_plans')
  if (error) throw new Error(error.message)
  return (data ?? []) as SubscriptionPlan[]
}

/** Changes a plan's price, length or offer line without a deploy. */
export async function saveSubscriptionPlan(plan: {
  code: string
  name_ar: string
  months: number
  price_egp: number
  list_price_egp?: number | null
  offer_note_ar?: string | null
  is_active: boolean
  sort_order?: number | null
  features_ar?: string[] | null
}): Promise<void> {
  const { error } = await client().rpc('platform_save_subscription_plan', {
    p_code: plan.code,
    p_name_ar: plan.name_ar,
    p_months: plan.months,
    p_price_egp: plan.price_egp,
    p_list_price_egp: plan.list_price_egp ?? null,
    p_offer_note_ar: plan.offer_note_ar ?? null,
    p_is_active: plan.is_active,
    p_sort_order: plan.sort_order ?? null,
    p_features_ar: plan.features_ar ?? null,
  })
  if (error) throw new Error(error.message)
}

/** Every way to pay, as stored, for the platform editor. */
export async function paymentChannels(): Promise<PaymentChannel[]> {
  const { data, error } = await client().rpc('platform_payment_channels')
  if (error) throw new Error(error.message)
  return (data ?? []) as PaymentChannel[]
}

/** Sets the number or account the shop owner pays to. An empty string clears it. */
export async function savePaymentChannel(channel: {
  method: string
  label_ar?: string | null
  account: string
  holder?: string | null
  note_ar?: string | null
  is_active: boolean
}): Promise<void> {
  const { error } = await client().rpc('platform_save_payment_channel', {
    p_method: channel.method,
    p_label_ar: channel.label_ar ?? null,
    p_account: channel.account,
    p_holder: channel.holder ?? null,
    p_note_ar: channel.note_ar ?? null,
    p_is_active: channel.is_active,
  })
  if (error) throw new Error(error.message)
}

/** The requests waiting on the platform owner, across every shop. */
export async function pendingPayments(): Promise<PendingPayment[]> {
  const { data, error } = await client().rpc('platform_pending_payments')
  if (error) throw new Error(error.message)
  return (data ?? []) as PendingPayment[]
}

/** Confirms a payment: the shop goes active and the period starts on the day it was paid. */
export async function confirmPayment(
  paymentId: number,
  paidOn?: string | null,
): Promise<{ shop_id: string; due_on: string; amount_egp: number; plan_name_ar: string; kind?: PlanAction; carried_days?: number }> {
  const { data, error } = await client().rpc('platform_confirm_payment', {
    p_payment_id: paymentId,
    p_paid_on: paidOn ?? null,
  })
  if (error) throw new Error(error.message)
  const result = data as {
    shop_id: string
    due_on: string
    amount_egp: number
    plan_name_ar: string
    kind?: PlanAction
    carried_days?: number
  }
  forgetBillingAnswer(result.shop_id)
  return result
}

/** Refuses a request. The shop keeps whatever state it had. */
export async function rejectPayment(paymentId: number, note?: string | null): Promise<void> {
  const { error } = await client().rpc('platform_reject_payment', {
    p_payment_id: paymentId,
    p_note: note ?? null,
  })
  if (error) throw new Error(error.message)
}

/** 499 as "499", 5000 as "5,000": the figures as he reads them. */
export function planPrice(value: number | string | null | undefined): string {
  const amount = Number(value ?? 0)
  return Number.isFinite(amount) ? amount.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'
}
