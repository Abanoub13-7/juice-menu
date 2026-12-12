import { supabase } from './supabase'
import { cairoToday, dayMonth, type Tone } from './platformBoard'
import type { PlanAction } from './platform'

/**
 * Everything about shop subscriptions in one call (public.platform_subscriptions_board):
 * where each shop stands, what is waiting on the platform owner, the requests already
 * decided, the plans with what they include, and the last changes per shop.
 *
 * The page shows these facts and nothing else: a shop state that the database does not
 * have is never drawn, and a figure that was not returned is never estimated.
 */

export type SubStatus = 'active' | 'expired' | 'suspended'
export type RequestStatus = 'pending' | 'confirmed' | 'rejected' | 'canceled'

export interface SubEvent {
  status: SubStatus
  previous_status: SubStatus | null
  reason: 'manual' | 'payment' | 'auto_due' | null
  note: string | null
  changed_at: string
  changed_by_email: string | null
  due_on: string | null
  plan_code: string | null
  amount_egp: number | null
  kind: PlanAction | null
}

export interface SubShop {
  id: string
  name_ar: string
  logo_url: string | null
  status: SubStatus
  due_on: string | null
  grace_days: number
  changed_at: string | null
  note: string | null
  plan_code: string | null
  plan_name_ar: string | null
  last_paid_on: string | null
  last_amount_egp: number | null
  pending_payment_id: number | null
  pending_amount_egp: number | null
  pending_plan_name_ar: string | null
  pending_requested_at: string | null
  events: SubEvent[]
}

export interface SubRequest {
  payment_id: number
  shop_id: string
  shop_name: string
  plan_code: string | null
  plan_name_ar: string | null
  amount_egp: number | null
  months: number | null
  kind: PlanAction | null
  method: string | null
  reference: string | null
  note: string | null
  proof_path: string | null
  requested_at: string
  requested_by_email: string | null
  period_start: string | null
  period_end: string | null
  carried_days: number | null
}

export interface DecidedRequest {
  payment_id: number
  shop_id: string
  shop_name: string
  plan_name_ar: string | null
  amount_egp: number | null
  status: Exclude<RequestStatus, 'pending'>
  kind: PlanAction | null
  paid_on: string | null
  decided_at: string | null
  requested_at: string
}

export interface SubPlan {
  code: string
  name_ar: string
  name_en: string | null
  months: number
  price_egp: number
  list_price_egp: number | null
  offer_note_ar: string | null
  features_ar: string[] | null
  is_active: boolean
  sort_order: number
}

export interface SubscriptionsBoardData {
  generated_at: string
  renewal_window_days: number
  totals: {
    shops: number
    active: number
    expired: number
    suspended: number
    due_soon: number
    late: number
    no_due: number
    requests_pending: number
    needs_owner: number
  }
  shops: SubShop[]
  requests: SubRequest[]
  decided: DecidedRequest[]
  plans: SubPlan[]
}

/** The platform owner's trial length, in days, as the database holds it. */
export async function trialSettings(): Promise<number> {
  if (!supabase) throw new Error('no-supabase')
  const { data, error } = await supabase.rpc('platform_trial_settings')
  if (error) throw error
  const days = Number((data as { trial_days?: number } | null)?.trial_days ?? 5)
  return Number.isFinite(days) && days > 0 ? days : 5
}

/**
 * Saves the trial length. The database refuses anything that is not a whole number of
 * days between one and a year, and moves every shop that is on a trial right now to the
 * new length counted from today; a paid shop is untouched and an expired trial stays out.
 */
export async function saveTrialDays(days: number): Promise<{ trial_days: number; trials_moved: number }> {
  if (!supabase) throw new Error('no-supabase')
  const { data, error } = await supabase.rpc('platform_set_trial_days', { p_days: days })
  if (error) throw new Error(error.message)
  const row = data as { trial_days?: number; trials_moved?: number } | null
  return { trial_days: Number(row?.trial_days ?? days), trials_moved: Number(row?.trials_moved ?? 0) }
}

export async function subscriptionsBoard(): Promise<SubscriptionsBoardData> {
  if (!supabase) throw new Error('no-supabase')
  const { data, error } = await supabase.rpc('platform_subscriptions_board')
  if (error) throw error
  if (!data || typeof data !== 'object') throw new Error('empty-board')
  return data as SubscriptionsBoardData
}

export const STATUS_LABEL: Record<SubStatus, string> = {
  active: 'نشط',
  expired: 'منتهي',
  suspended: 'موقوف',
}

export const REQUEST_STATUS_LABEL: Record<Exclude<RequestStatus, 'pending'>, string> = {
  confirmed: 'اتأكد',
  rejected: 'مرفوض',
  canceled: 'ملغي',
}

/** Whole days from today to a plain date. Negative means the date has passed. */
export function daysTo(day: string | null): number | null {
  if (!day) return null
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${cairoToday()}T00:00:00Z`)) / 86_400_000)
}

export type ShopStateKey = 'active' | 'due' | 'late' | 'expired' | 'suspended'

export interface ShopState {
  key: ShopStateKey
  text: string
  tone: Tone
  /** The line under the shop name: when it is due, or why it needs him. */
  note: string
  /** True when something here is his to fix, not just a date. */
  needsOwner: boolean
}

/**
 * Where a shop stands. "قرب يستحق" and "متأخر" are read from the due date and the grace
 * days the database stores, using the renewal window he set; the three states the
 * database itself keeps are shown as they are.
 */
export function shopState(shop: SubShop, windowDays: number): ShopState {
  if (shop.status === 'suspended') {
    return { key: 'suspended', text: 'موقوف', tone: 'red', note: shop.note ?? 'الاشتراك موقوف بإيدك', needsOwner: true }
  }
  if (shop.status === 'expired') {
    return {
      key: 'expired',
      text: 'منتهي',
      tone: 'orange',
      note: shop.due_on ? `الاشتراك خلص في ${dayMonth(shop.due_on)}` : 'الاشتراك خلص',
      needsOwner: true,
    }
  }
  const left = daysTo(shop.due_on)
  if (left === null) {
    return { key: 'active', text: 'نشط', tone: 'lime', note: 'من غير تاريخ استحقاق متسجل', needsOwner: false }
  }
  if (left < -shop.grace_days) {
    return {
      key: 'late',
      text: 'متأخر',
      tone: 'orange',
      note: `كان مستحق ${dayMonth(shop.due_on as string)} وعدّت أيام السماح`,
      needsOwner: true,
    }
  }
  if (left <= 0) {
    return { key: 'due', text: 'يستحق', tone: 'orange', note: `${dayMonth(shop.due_on as string)} · في أيام السماح`, needsOwner: true }
  }
  if (left <= windowDays) {
    return { key: 'due', text: 'قرب يستحق', tone: 'orange', note: `باقي ${left} يوم · ${dayMonth(shop.due_on as string)}`, needsOwner: true }
  }
  return { key: 'active', text: 'نشط', tone: 'lime', note: `يستحق ${dayMonth(shop.due_on as string)}`, needsOwner: false }
}

/** "499" / "5,000": the figures as he reads them. */
export function price(value: number | string | null | undefined): string {
  const amount = Number(value ?? 0)
  return Number.isFinite(amount) ? amount.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'
}

/** A timestamp as "8/12 · 5:40 م". */
export function stamp(iso: string): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
  const time = new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })
  return `${dayMonth(day)} · ${time}`
}
