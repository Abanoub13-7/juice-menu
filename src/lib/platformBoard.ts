import { supabase } from './supabase'

/**
 * The platform board: one call returns every fact the platform owner's home page
 * draws. The database counts them (public.platform_board), so the page never adds
 * figures up itself and nothing can drift from the data.
 *
 * The board is about the shops: how many there are, how much each one actually uses
 * the platform, where its subscription stands, whether it is set up properly, and how
 * many tables it runs. Orders and money are deliberately not part of it.
 */

export interface BoardDailyPoint {
  day: string
  orders: number
}

export type BoardSubscriptionStatus = 'active' | 'expired' | 'suspended'

export interface BoardShop {
  id: string
  name_ar: string
  name_en: string
  logo_url: string | null
  is_active: boolean
  created_at: string
  updated_at: string
  subscription_status: BoardSubscriptionStatus
  subscription_due_on: string | null
  grace_days: number
  table_limit: number
  owner_email: string | null
  staff: number
  menu_rows: number
  menu_active_rows: number
  categories: number
  addons: number
  tables: number
  open_tables: number
  push_devices: number
  /** Kept for the activity strip only: the page never shows a count of orders. */
  orders_today: number
  orders_7d: number
  orders_30d: number
  orders_total: number
  last_order_at: string | null
  active_days_7d: number
  active_days_30d: number
  daily: BoardDailyPoint[]
  plan_code: string | null
  plan_name_ar: string | null
  pending_payment_id: number | null
  pending_amount_egp: number | null
  has_address: boolean
  has_phone: boolean
  has_location: boolean
  delivery_enabled: boolean
  has_logo: boolean
  has_cover: boolean
}

export interface BoardTotals {
  shops: number
  shops_active: number
  shops_new_30d: number
  shops_using_today: number
  shops_using_7d: number
  subs_active: number
  subs_expired: number
  subs_suspended: number
  subs_pending: number
  subs_due_soon: number
  tables: number
  open_tables: number
  table_capacity: number
  staff: number
  menu_rows: number
  categories: number
  push_devices: number
  alerts_unseen: number
  alerts_7d: number
}

export interface PlatformBoardData {
  generated_at: string
  totals: BoardTotals
  shops: BoardShop[]
}

export async function platformBoard(): Promise<PlatformBoardData> {
  if (!supabase) throw new Error('no-supabase')
  const { data, error } = await supabase.rpc('platform_board')
  if (error) throw error
  if (!data || typeof data !== 'object') throw new Error('empty-board')
  return data as PlatformBoardData
}

/* ---------------------------------------------------------------- *
 * Dates. The shops run on Cairo time, so "today" and "yesterday" are
 * the shop's days, not the reader's.
 * ---------------------------------------------------------------- */

const cairoDay = (value: Date | string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(typeof value === 'string' ? new Date(value) : value)

export function cairoToday(): string {
  return cairoDay(new Date())
}

/** Whole days between a timestamp and today, in Cairo days. 0 is today, 1 is yesterday. */
export function daysAgo(iso: string | null): number | null {
  if (!iso) return null
  const then = cairoDay(iso)
  return Math.round((Date.parse(`${cairoToday()}T00:00:00Z`) - Date.parse(`${then}T00:00:00Z`)) / 86_400_000)
}

export function cairoTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Cairo',
  })
}

/** The weekday as he says it, short enough to sit under a dot at phone width. */
const SHORT_DAYS = ['حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة', 'سبت']

export function shortDay(day: string): string {
  return SHORT_DAYS[new Date(`${day}T00:00:00`).getDay()] ?? ''
}

/** "النهارده 10:50" / "امبارح" / "من 5 أيام" — how long the shop has been quiet. */
export function lastActivity(iso: string | null): string {
  const days = daysAgo(iso)
  if (days === null) return 'لسه مفيش نشاط'
  if (days <= 0) return `النهارده ${cairoTime(iso as string)}`
  if (days === 1) return `امبارح ${cairoTime(iso as string)}`
  return `من ${days} يوم`
}

export function dayMonth(day: string): string {
  const [year, month, date] = day.split('-')
  return `${Number(date)}/${Number(month)}/${year}`
}

/* ---------------------------------------------------------------- *
 * What the page says about a shop.
 * ---------------------------------------------------------------- */

export type Tone = 'lime' | 'orange' | 'red' | 'quiet'

export interface SubscriptionLine {
  text: string
  tone: Tone
  /** The extra line under the name: when it is due, or why it needs him. */
  note: string | null
}

/** Where the shop stands with its subscription, in his words. */
export function subscriptionLine(shop: BoardShop): SubscriptionLine {
  const due = shop.subscription_due_on
  const left = due ? (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${cairoToday()}T00:00:00Z`)) / 86_400_000 : null
  if (shop.subscription_status === 'suspended') {
    return { text: 'موقوف', tone: 'red', note: 'الاشتراك موقوف بإيدك' }
  }
  if (shop.subscription_status === 'expired') {
    return { text: 'منتهي', tone: 'orange', note: due ? `كان مستحق ${dayMonth(due)}` : null }
  }
  if (left === null) return { text: 'نشط', tone: 'lime', note: 'من غير تاريخ استحقاق' }
  if (left < 0) return { text: 'متأخر', tone: 'orange', note: `كان مستحق ${dayMonth(due as string)}` }
  if (left === 0) return { text: 'يستحق النهارده', tone: 'orange', note: dayMonth(due as string) }
  if (left <= 7) return { text: 'قرب يستحق', tone: 'orange', note: `باقي ${left} يوم` }
  return { text: 'نشط', tone: 'lime', note: `يستحق ${dayMonth(due as string)}` }
}

export type HealthLevel = 'high' | 'low'

export interface HealthIssue {
  key: string
  text: string
  level: HealthLevel
}

/**
 * What is wrong with a shop, in the order he would fix it. An empty list means the
 * shop is set up and running. Nothing here is a guess: every line is a fact the
 * board returned.
 */
export function healthIssues(shop: BoardShop): HealthIssue[] {
  const issues: HealthIssue[] = []
  if (shop.menu_rows === 0) {
    issues.push({ key: 'menu', text: 'المنيو فاضي، مفيش ولا صنف', level: 'high' })
  } else if (shop.menu_active_rows === 0) {
    issues.push({ key: 'menu-off', text: 'كل أصناف المنيو متقفلة', level: 'high' })
  }
  if (shop.subscription_status === 'suspended') {
    issues.push({ key: 'suspended', text: 'الاشتراك موقوف، المحل مش شغال', level: 'high' })
  } else if (shop.subscription_status === 'expired') {
    issues.push({ key: 'expired', text: 'الاشتراك منتهي', level: 'high' })
  } else if (shop.subscription_due_on) {
    const late = -1 * (Date.parse(`${shop.subscription_due_on}T00:00:00Z`) - Date.parse(`${cairoToday()}T00:00:00Z`)) / 86_400_000
    if (late > Math.max(shop.grace_days, 0)) {
      issues.push({ key: 'late', text: `الاشتراك متأخر من ${dayMonth(shop.subscription_due_on)}`, level: 'high' })
    }
  }
  const quiet = daysAgo(shop.last_order_at)
  if (quiet === null || quiet >= 14) {
    issues.push({ key: 'idle', text: 'المحل مش بيستخدم المنصة من أسبوعين', level: 'high' })
  }
  if (shop.push_devices === 0) {
    issues.push({ key: 'push', text: 'مفيش تليفون متوصّل بالإشعارات، الطلبات مش هترن', level: 'high' })
  }
  if (!shop.has_logo) issues.push({ key: 'logo', text: 'مفيش لوجو للمحل', level: 'low' })
  if (!shop.has_cover) issues.push({ key: 'cover', text: 'مفيش صورة غلاف للمنيو', level: 'low' })
  if (!shop.has_address || !shop.has_phone) {
    issues.push({ key: 'contact', text: 'بيانات المحل ناقصة (عنوان أو رقم)', level: 'low' })
  }
  if (!shop.has_location) issues.push({ key: 'location', text: 'موقع المحل مش متحدد على الخريطة', level: 'low' })
  if (shop.tables === 0) issues.push({ key: 'tables', text: 'مفيش طاولات مسجلة، الطلبات من الترابيزة مقفولة', level: 'low' })
  return issues
}

/** The week the shop had, as seven marks: one per Cairo day, oldest first. */
export function weekMarks(shop: BoardShop): { day: string; active: boolean; today: boolean }[] {
  const today = cairoToday()
  const days = shop.daily.slice(-7)
  if (days.length === 0) return []
  return days.map((point) => ({
    day: point.day,
    active: point.orders > 0,
    today: point.day === today,
  }))
}
