/**
 * Delivery for one shop: the settings the shop keeps, the settings a guest is
 * allowed to see, and the call that places the order.
 *
 * The database decides everything that matters: whether delivery is switched on,
 * whether it is open right now, whether the area is covered, whether the cart
 * reaches the minimum, and the fee. The page only shows what it was told.
 */
import { supabase } from './supabase'
import { getActiveShopId } from './shop'
import type { CartLine } from '../types/cart'

export class DeliveryError extends Error {
  /** Arabic message safe to show to a customer. */
  userMessage: string
  constructor(userMessage: string, technicalMessage?: string) {
    super(technicalMessage ?? userMessage)
    this.userMessage = userMessage
  }
}

function requireClient() {
  if (!supabase) {
    throw new DeliveryError('التوصيل غير مفعّل على هذا الجهاز حاليًا', 'Supabase is not configured')
  }
  return supabase
}

/** Where the guest is, as the phone reported it: the pin they shared, if any. */
export interface DeliveryLocation {
  lat: number
  lng: number
}

/** The one shape a phone number is kept in: eleven digits starting 010, 011, 012
 *  or 015. A phone keyboard can add spaces, dashes, Arabic-Indic digits or a +20
 *  or 0020 prefix, so those are turned into that shape instead of being refused.
 *  The database runs the same normalisation in normalize_egyptian_mobile, and the
 *  two must agree: what the page accepts, place_delivery_order accepts. */
export function normalizeEgyptianMobile(raw: string): string {
  const ascii = raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
  let digits = ascii.replace(/[^0-9+]/g, '')
  if (digits.startsWith('+20')) digits = '0' + digits.slice(3)
  else if (digits.startsWith('0020')) digits = '0' + digits.slice(4)
  else if (digits.startsWith('20') && digits.length === 12) digits = '0' + digits.slice(2)
  return digits
}

/** True only for a number a courier can actually dial: the normalised shape, with
 *  the nine digits after 01 not all the same. */
export function isEgyptianMobile(raw: string): boolean {
  const digits = normalizeEgyptianMobile(raw)
  if (!/^01[0125][0-9]{8}$/.test(digits)) return false
  return !/^(.)\1{8}$/.test(digits.slice(2))
}

/** Straight-line kilometres between two points, the same formula the database uses
 *  to pick a delivery band. */
export function distanceKm(a: DeliveryLocation, b: DeliveryLocation): number {
  const rad = (deg: number) => (deg * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

/** Opens the pin in the map app on the phone that taps it. */
export function mapLink(location: DeliveryLocation): string {
  return `https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`
}

export interface DeliveryArea {
  id: string
  name: string
  fee: number
  active?: boolean
  /** The outer edge of this band, in km from the shop. A band with no radius is
   *  only picked by hand, by a guest who would not share their place. */
  radius_km?: number | null
}

/** One day of the week: a window, or closed. Keyed "0".."6" by the day of week,
 *  where 0 is Sunday, the same numbering the database uses. */
export interface DeliveryDay {
  open?: string
  close?: string
  closed?: boolean
}

export type DeliveryHours = Record<string, DeliveryDay>

/** Everything the shop edits, as the settings screen holds it. */
export interface DeliverySettings {
  enabled: boolean
  name: string
  minimum: number
  hours: DeliveryHours
  areas: DeliveryArea[]
  payment_cash: boolean
  payment_vodafone: boolean
  vodafone_number: string
  estimate: string
  /** The shop's own pin: every band is measured from it. */
  latitude: number | null
  longitude: number | null
}

/** What a guest is shown: no inactive areas, no settings the shop keeps private. */
export interface PublicDelivery {
  enabled: boolean
  name?: string
  minimum?: number
  areas?: { id: string; name: string; fee: number; radius_km?: number | null }[]
  hours?: DeliveryHours
  payment_cash?: boolean
  payment_vodafone?: boolean
  wallet_reservations?: boolean
  estimate?: string
  latitude?: number | null
  longitude?: number | null
  today?: { day: number; window: DeliveryDay; open_now: boolean }
  /** Present only when the platform has both captcha keys set. Empty means no check. */
  turnstile_site_key?: string
}

const DAY_NAMES_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const DAY_NAMES_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** The Arabic week starts on Saturday, so the settings screen lists the days that way. */
export const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5]

export function dayName(dow: number, lang: 'ar' | 'en' = 'ar'): string {
  return (lang === 'en' ? DAY_NAMES_EN : DAY_NAMES_AR)[dow] ?? String(dow)
}

/**
 * The shop's delivery settings for a guest. A shop that has never touched delivery,
 * or a database that has not had the delivery columns added yet, comes back as
 * "off" rather than as an error: the menu keeps working either way.
 */
export async function getPublicDelivery(shopId = getActiveShopId()): Promise<PublicDelivery> {
  const client = supabase
  if (!client) return { enabled: false }
  try {
    const { data, error } = await client.rpc('public_delivery_settings', { p_shop_id: shopId })
    if (error || !data) return { enabled: false }
    return data as PublicDelivery
  } catch {
    return { enabled: false }
  }
}

export async function getDeliverySettings(shopId = getActiveShopId()): Promise<DeliverySettings> {
  const { data, error } = await requireClient().rpc('admin_get_delivery_settings', { p_shop_id: shopId })
  if (error || !data) throw new DeliveryError('تعذر تحميل إعدادات التوصيل', error?.message)
  const raw = data as DeliverySettings
  return {
    enabled: Boolean(raw.enabled),
    name: raw.name ?? 'دليفري',
    minimum: Number(raw.minimum ?? 0),
    hours: raw.hours ?? {},
    areas: Array.isArray(raw.areas) ? raw.areas : [],
    payment_cash: raw.payment_cash !== false,
    payment_vodafone: Boolean(raw.payment_vodafone),
    vodafone_number: raw.vodafone_number ?? '',
    estimate: raw.estimate ?? '',
    latitude: raw.latitude === null || raw.latitude === undefined ? null : Number(raw.latitude),
    longitude: raw.longitude === null || raw.longitude === undefined ? null : Number(raw.longitude),
  }
}

export async function saveDeliverySettings(settings: DeliverySettings, shopId = getActiveShopId()): Promise<DeliverySettings> {
  const { data, error } = await requireClient().rpc('admin_save_delivery_settings', {
    p_shop_id: shopId,
    p_settings: settings,
  })
  if (error || !data) throw new DeliveryError(refusalText(error?.message) ?? 'تعذر حفظ إعدادات التوصيل', error?.message)
  return data as DeliverySettings
}

/**
 * Saves only the fields that changed.
 *
 * The whole-form save writes every field at once, so a phone that was offline for an
 * hour would put its stale copy of the other fields back on top of whatever another
 * device changed meanwhile. This sends the changed fields alone; the database holds
 * the shop row, lays them on the settings as they are at that moment, and runs the
 * same validation the whole-form save uses.
 */
export async function patchDeliverySettings(patch: Partial<DeliverySettings>, shopId = getActiveShopId()): Promise<DeliverySettings> {
  const { data, error } = await requireClient().rpc('admin_patch_delivery_settings', {
    p_shop_id: shopId,
    p_patch: patch,
  })
  if (error || !data) throw new DeliveryError(refusalText(error?.message) ?? 'تعذر حفظ إعدادات التوصيل', error?.message)
  return data as DeliverySettings
}

export interface DeliveryOrderInput {
  lines: CartLine[]
  name: string
  phone: string
  address: string
  areaId: string
  payment: 'cash' | 'vodafone_cash'
  /** The pin the guest shared, when they pressed the location button. */
  location?: DeliveryLocation | null
  /** The moment the guest asked for, when they did not want it as soon as possible. */
  requestedFor?: string | null
  /** The captcha answer, when the shop's page asked for one. */
  captchaToken?: string | null
  /** The path of the transfer picture a wallet payment carries. The database refuses
   *  a Vodafone Cash order without one, so the page uploads it before it calls. */
  paymentProof?: string | null
}

export interface PlacedDeliveryOrder {
  id: string
  public_token: string
  display_code: string
  total_amount: number
  subtotal?: number
  delivery_fee?: number
  created_at: string
  delivery_area?: string
  payment_method?: string
  delivery_confirmed?: boolean
  customer_location?: DeliveryLocation | null
}

/** The server's refusal, said in words a customer reads on their phone. */
export function refusalText(technical?: string): string | null {
  if (!technical) return null
  if (technical.includes('Delivery is closed for this shop')) return 'التوصيل متوقف في المحل ده دلوقتي'
  if (technical.includes('Delivery is closed right now')) return 'التوصيل مقفول دلوقتي، جرّب في مواعيد العمل'
  if (technical.includes('This area is not covered for delivery')) return 'المنطقة دي مش متاحة للتوصيل'
  if (technical.includes('Vodafone Cash is not available')) return 'فودافون كاش مش متاح دلوقتي'
  if (technical.includes('Cash is not accepted')) return 'الدفع كاش مش متاح دلوقتي'
  if (technical.includes('below the delivery minimum')) return 'الطلب أقل من الحد الأدنى للتوصيل'
  if (technical.includes('valid phone number')) return 'رقم الموبايل مش مظبوط'
  if (technical.includes('address is required')) return 'اكتب العنوان بالتفصيل'
  if (technical.includes('Too many open orders')) return 'عندك طلبات لسه مفتوحة من الرقم ده، كلّم المحل أو استنى شوية'
  if (technical.includes('too many delivery orders')) return 'المحل واخد طلبات كتير دلوقتي، جرّب تاني بعد شوية'
  if (technical.includes('quick check')) return 'التحقق مش عدّى، جرّب تاني'
  if (technical.includes('Unknown payment method')) return 'اختار طريقة الدفع'
  if (technical.includes('A transfer proof is required')) return 'ابعت صورة تحويل فودافون كاش الأول'
  if (technical.includes('Invalid transfer proof')) return 'الصورة مش وصلت صح، جرّب ترفعها تاني'
  if (technical.includes('today or the next open day')) return 'الوقت ده مش متاح، اختار من المواعيد اللي ظاهرة'
  if (technical.includes('does not deliver at that time')) return 'المحل مش بيفتح في الوقت ده، اختار موعد تاني'
  return null
}

/**
 * The captcha path: the order goes through the edge function, which checks the
 * answer with Cloudflare and leaves a one-use pass the database will not accept
 * an order without. Used only when the shop's page showed the check.
 */
async function placeDeliveryOrderWithCaptcha(
  input: DeliveryOrderInput,
  shopId: string,
  items: unknown[],
  captchaToken: string,
): Promise<PlacedDeliveryOrder> {
  const client = requireClient()
  const { data, error } = await client.functions.invoke('place-delivery-order', {
    body: {
      shop_id: shopId,
      items,
      name: input.name.trim(),
      phone: input.phone.trim(),
      address: input.address.trim(),
      area_id: input.areaId,
      payment: input.payment,
      location: input.location ?? null,
      requested_for: input.requestedFor ?? null,
      payment_proof: input.paymentProof ?? null,
      captcha_token: captchaToken,
    },
  })
  if (error) {
    let technical = ''
    try {
      const response = (error as { context?: Response }).context
      if (response && typeof response.json === 'function') {
        const body = (await response.json()) as { message?: string }
        technical = body?.message ?? ''
      }
    } catch {
      // the function said something that was not JSON; the generic line stands
    }
    throw new DeliveryError(refusalText(technical) ?? 'تعذر إرسال الطلب، برجاء المحاولة تاني', technical || error.message)
  }
  if (!data) throw new DeliveryError('تعذر إرسال الطلب، برجاء المحاولة تاني')
  return data as PlacedDeliveryOrder
}

export async function placeDeliveryOrder(input: DeliveryOrderInput, shopId = getActiveShopId()): Promise<PlacedDeliveryOrder> {
  const client = requireClient()
  if (input.lines.length === 0) throw new DeliveryError('السلة فارغة، ضيف حاجة الأول')

  const items = input.lines.map((line) => ({
    product_id: line.productId,
    size: line.sizeLabel,
    quantity: line.quantity,
    notes: line.notes,
    addon_ids: line.addons.map((addon) => addon.id),
  }))
  if (input.captchaToken) {
    return placeDeliveryOrderWithCaptcha(input, shopId, items, input.captchaToken)
  }

  const { data, error } = await client.rpc('place_delivery_order', {
    p_shop_id: shopId,
    p_items: items,
    p_customer_name: input.name.trim(),
    p_customer_phone: input.phone.trim(),
    p_customer_address: input.address.trim(),
    p_area_id: input.areaId,
    p_payment_method: input.payment,
    p_customer_location: input.location ?? null,
    p_requested_for: input.requestedFor ?? null,
    p_payment_proof: input.paymentProof ?? null,
  })
  if (error || !data) {
    throw new DeliveryError(refusalText(error?.message) ?? 'تعذر إرسال الطلب، برجاء المحاولة تاني', error?.message)
  }
  return data as PlacedDeliveryOrder
}

/**
 * A pickup order: the guest collects from the shop. Same items, same pricing, same
 * answer as a delivery order - the database writes both through one function - but no
 * address, no area, no location, no fee and no delivery minimum. The captcha and the
 * per-hour ceiling are the delivery path's; a pickup order goes straight in.
 */
export async function placePickupOrder(input: {
  lines: DeliveryOrderInput['lines']
  name: string
  phone: string
  payment: 'cash' | 'vodafone_cash'
  requestedFor?: string | null
  /** The transfer picture a wallet payment carries, as its path in the bucket. */
  paymentProof?: string | null
}, shopId = getActiveShopId()): Promise<PlacedDeliveryOrder> {
  const client = requireClient()
  if (input.lines.length === 0) throw new DeliveryError('السلة فاضية، ضيف حاجة الأول')

  const items = input.lines.map((line) => ({
    product_id: line.productId,
    size: line.sizeLabel,
    quantity: line.quantity,
    notes: line.notes,
    addon_ids: line.addons.map((addon) => addon.id),
  }))

  const { data, error } = await client.rpc('place_pickup_order', {
    p_shop_id: shopId,
    p_items: items,
    p_customer_name: input.name.trim(),
    p_customer_phone: input.phone.trim(),
    p_payment_method: input.payment,
    p_requested_for: input.requestedFor ?? null,
    p_payment_proof: input.paymentProof ?? null,
  })
  if (error || !data) {
    throw new DeliveryError(refusalText(error?.message) ?? 'تعذر إرسال الطلب، برجاء المحاولة تاني', error?.message)
  }
  return data as PlacedDeliveryOrder
}

export interface DeliveryOrderInfo {
  id: string
  channel: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_address: string | null
  delivery_area: string | null
  delivery_fee: number | null
  delivery_distance_km: number | null
  payment_method: string | null
  delivery_confirmed: boolean | null
  customer_location: DeliveryLocation | null
  requested_for?: string | null
}

/**
 * The delivery details of the orders on the board, keyed by order id.
 *
 * The orders table is closed to shop accounts, so this asks a function that hands
 * back only the delivery columns of the caller's own shop. Before the delivery
 * columns exist the read fails and the board is exactly what it was: a shop that
 * has not switched delivery on never sees a gap or an error.
 */
export async function getDeliveryOrderInfo(orderIds: string[]): Promise<Record<string, DeliveryOrderInfo>> {
  if (!supabase || orderIds.length === 0) return {}
  try {
    const { data, error } = await supabase.rpc('list_order_delivery_info', { p_order_ids: orderIds.slice(0, 200) })
    if (error || !data) return {}
    // Every row is kept, whatever its channel. Dropping the pickup ones here is what
    // made a pickup order invisible on the review queue: the page asked this map which
    // orders came from outside the shop, and a pickup order had been removed from it.
    const map: Record<string, DeliveryOrderInfo> = {}
    for (const row of data as DeliveryOrderInfo[]) map[row.id] = row
    return map
  } catch {
    return {}
  }
}


/** What the guest's own order page shows about a delivery order, including whether
 *  staff have confirmed it yet. Null for a table order or an unknown link. */
export interface DeliveryTracking {
  id: string
  display_code: string
  status: string
  delivery_confirmed: boolean
  customer_name: string | null
  customer_phone: string | null
  customer_address: string | null
  customer_location: DeliveryLocation | null
  delivery_area: string | null
  delivery_fee: number | null
  delivery_distance_km: number | null
  payment_method: string | null
  total_amount: number
  created_at: string
  updated_at: string
  shop?: { id: string; name_ar: string; name_en: string | null; phone: string | null }
}

export async function getDeliveryTracking(token: string): Promise<DeliveryTracking | null> {
  const client = supabase
  if (!client) return null
  try {
    const { data, error } = await client.rpc('public_delivery_tracking', { p_token: token })
    if (error || !data) return null
    return data as DeliveryTracking
  } catch {
    return null
  }
}

/** Staff marks a delivery order confirmed after calling the customer. Until then
 *  the order cannot move to preparing, and the server refuses the move itself. */
export async function confirmDeliveryOrder(orderId: string): Promise<void> {
  const { error } = await requireClient().rpc('staff_confirm_delivery_order', { p_order_id: orderId })
  if (error) throw new DeliveryError('تعذر تأكيد الطلب', error.message)
}
