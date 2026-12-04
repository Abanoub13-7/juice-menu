import { supabase } from './supabase'
import { OrderError } from './orders'
import type { OrderWithItems } from '../types/order'
import { BUSINESS_TIME_ZONE } from '../utils/format'
import { getActiveShopId } from './shop'

/**
 * Read-only data access for the daily order report.
 * It goes through the `list_orders_for_day_shop` function, which checks that the
 * signed-in user is a member of the shop and returns that shop's orders for the
 * requested window in one call. Nothing here writes, and the browser never reads
 * `orders` / `order_items` directly.
 */

function requireClient() {
  if (!supabase) {
    throw new OrderError('التقرير غير متاح — لم يتم ربط قاعدة البيانات', 'Supabase is not configured')
  }
  return supabase
}

/** Offset (ms) of `timeZone` from UTC at the given instant. */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  const asUtc = Date.UTC(pick('year'), pick('month') - 1, pick('day'), pick('hour'), pick('minute'), pick('second'))
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

/** The UTC instant at which calendar day `dateStr` (YYYY-MM-DD) begins in `timeZone`. */
export function startOfZonedDay(dateStr: string, timeZone: string = BUSINESS_TIME_ZONE): Date {
  const [year, month, day] = dateStr.split('-').map(Number)
  const guess = Date.UTC(year, month - 1, day)
  const first = guess - zoneOffsetMs(guess, timeZone)
  return new Date(guess - zoneOffsetMs(first, timeZone))
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/** Today's calendar date (YYYY-MM-DD) in the business time zone. */
export function todayInBusinessZone(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function isValidDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
}

/**
 * Fetches EVERY order created on `dateStr` (business-local day) with its items.
 * No status filter is applied: all statuses are included.
 */
export async function listOrdersForDay(dateStr: string): Promise<OrderWithItems[]> {
  if (!isValidDateString(dateStr)) throw new OrderError('تاريخ غير صالح')
  const client = requireClient()
  const startIso = startOfZonedDay(dateStr).toISOString()
  const endIso = startOfZonedDay(addDaysToDateString(dateStr, 1)).toISOString()

  const { data, error } = await client.rpc('list_orders_for_day_shop', {
    p_shop_id: getActiveShopId(),
    p_from: startIso,
    p_to: endIso,
  })
  if (error) throw new OrderError('تعذر تحميل طلبات اليوم', error.message)
  return (data ?? []) as OrderWithItems[]
}
