import { supabase } from './supabase'
import type { BillingOverview, SubscriptionStatus } from './platform'

function client() {
  if (!supabase) throw new Error('no-supabase')
  return supabase
}

/**
 * The part of a shop's subscription that a customer's page reads, kept apart from
 * lib/platform.ts.
 *
 * platform.ts is the platform console's whole data layer, and it imports the two-step
 * security helpers; a guest opening a menu needs none of that, only the state of the one
 * shop in front of them. Keeping these three here is what lets the menu's chunk graph
 * leave the console's data layer out.
 */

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

/** Everything the shop owner's subscription page shows, in one call. */
export async function shopBillingOverview(shopId: string): Promise<BillingOverview | null> {
  const { data, error } = await client().rpc('shop_billing_overview', { p_shop_id: shopId })
  if (error) throw new Error(error.message)
  return (data ?? null) as BillingOverview | null
}
