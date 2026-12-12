import { supabase } from './supabase'
import { DeliveryError, refusalText, type DeliveryLocation } from './delivery'
import type { CartLine } from '../types/cart'

export interface WalletReservation {
  reference: string
  code: string
  total: number
  currency: string | null
  shop_phone: string
  pay_by: string
  recover_by: string
  server_time: string
  recipient: string | null
  receipt_received: boolean
  conversion_failed: boolean
  late: boolean | null
  order_token: string | null
  order_id: string | null
  display_code: string | null
  created_at: string | null
}

function client() {
  if (!supabase) throw new Error('Supabase not configured')
  return supabase
}

export async function reserveWallet(input: {
  shop: string; token: string; lines: CartLine[]; name: string; phone: string
  address: string; area: string; location: DeliveryLocation | null
  requested: string | null; channel: 'delivery' | 'pickup'; captcha: string | null
}): Promise<WalletReservation> {
  const { data, error } = await client().functions.invoke('place-delivery-order', { body: {
    action: 'reserve_wallet', reservation_token: input.token, shop_id: input.shop,
    items: input.lines.map(l => ({ product_id: l.productId, size: l.sizeLabel, quantity: l.quantity, notes: l.notes, addon_ids: l.addons.map(a => a.id) })),
    name: input.name, phone: input.phone, address: input.address, area_id: input.area,
    location: input.location, requested_for: input.requested, channel: input.channel, captcha_token: input.captcha,
  } })
  if (error || !data) {
    const response = (error as { context?: Response } | null)?.context
    const body = await response?.json().catch(() => null)
    throw new DeliveryError(refusalText(body?.message) ?? 'مقدرناش نحجز الطلب. جرّب تاني قبل ما تحوّل أي فلوس.')
  }
  return data as WalletReservation
}

export async function readWallet(shop: string, token: string): Promise<WalletReservation | null> {
  const { data, error } = await client().rpc('wallet_reservation_view', { p_shop: shop, p_token: token })
  if (error) throw error
  return data as WalletReservation | null
}

/**
 * A receipt photo is re-encoded on the phone before it is sent.
 *
 * The upload runs as an anonymous caller with a short statement timeout, and an
 * 8 MiB photo took longer than that: the guest got a server error and no receipt.
 * The longest edge is capped at 1600 px and the quality is walked down until the
 * picture is a couple of megabytes, which is more than enough to read a transfer.
 * Anything that still cannot fit under 3 MB is refused with a message that says
 * what to do, instead of failing after the transfer was already made.
 */
export const RECEIPT_SEND_LIMIT = 3 * 1024 * 1024
export const RECEIPT_TARGET = 2 * 1024 * 1024
const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export async function prepareReceipt(file: File): Promise<{ type: string; base64: string }> {
  if (!RECEIPT_TYPES.includes(file.type)) {
    throw new Error('صورة الإيصال لازم تكون JPG أو PNG')
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('مقدرناش نقرا الصورة دي. صوّر الإيصال تاني أو اختار صورة JPG أو PNG.')
  }
  const longest = Math.max(bitmap.width, bitmap.height)
  const scale = longest > 1600 ? 1600 / longest : 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('مقدرناش نجهّز الصورة. جرّب من متصفح تاني.')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  let blob: Blob | null = null
  for (const quality of [0.82, 0.7, 0.6, 0.5, 0.4]) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= RECEIPT_TARGET) break
  }
  if (!blob) throw new Error('مقدرناش نجهّز الصورة. جرّب تاني.')
  if (blob.size > RECEIPT_SEND_LIMIT) {
    throw new Error('الصورة لسه كبيرة. صوّر الإيصال تاني من قريب، أو اختار صورة أصغر.')
  }
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
  return { type: 'image/jpeg', base64 }
}

export async function sendWalletReceipt(shop: string, token: string, file: File): Promise<WalletReservation> {
  const prepared = await prepareReceipt(file)
  const { data, error } = await client().rpc('submit_wallet_receipt', {
    p_shop: shop, p_token: token, p_type: prepared.type, p_base64: prepared.base64,
  })
  if (error || !data) throw error ?? new Error('Receipt was not recorded')
  return data as WalletReservation
}

export type ShopReceipt = { reference: string; code: string; order_id: string | null; late: boolean; converted?: boolean; needs_attention?: boolean; total: number; phone: string }
export async function shopWalletReceipts(shop: string, ids: string[], code?: string): Promise<ShopReceipt[]> {
  const { data, error } = await client().rpc('shop_wallet_receipts', { p_shop: shop, p_orders: ids.slice(0, 200), p_code: code ?? null })
  if (error) throw error
  return data as ShopReceipt[]
}
export async function shopWalletImage(shop: string, reference: string): Promise<string> {
  const { data, error } = await client().rpc('shop_wallet_receipt', { p_shop: shop, p_reference: reference })
  if (error || !data) throw error ?? new Error('No receipt image')
  const { mime, image } = data as { mime: string; image: string }
  if (!['image/png','image/jpeg','image/webp'].includes(mime)) throw new Error('Invalid image type')
  return `data:${mime};base64,${image}`
}
export async function resolveWalletReceipt(shop: string, reference: string) {
  const { error } = await client().rpc('resolve_wallet_receipt', { p_shop: shop, p_reference: reference })
  if (error) throw error
}

// Keep every still-recoverable reference on this device. The URL fragment can also be saved independently.
const walletKey = (shop: string) => `jm.wallet-reservation:${shop}`
type SavedWallet = { token: string; expires: string; reference?: string }
export function savedWallets(shop: string): SavedWallet[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(walletKey(shop)) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((entry): entry is SavedWallet => entry && typeof entry.token === 'string'
      && typeof entry.expires === 'string' && Date.parse(entry.expires) > Date.now())
  } catch { return [] }
}
export function saveWalletToken(shop: string, token: string, expires: string, reference?: string) {
  try {
    localStorage.setItem(walletKey(shop), JSON.stringify([{ token, expires, reference }, ...savedWallets(shop).filter(r => r.token !== token)]))
  } catch { /* The URL fragment is independently recoverable. */ }
}
export function savedWalletToken(shop: string) { return savedWallets(shop)[0]?.token ?? null }

export type SuspendedReceipt = Pick<ShopReceipt, 'reference' | 'code' | 'late' | 'total' | 'phone' | 'needs_attention'> & { currency: string | null; received_at: string }
export async function suspendedReceipts(shop: string, code?: string): Promise<SuspendedReceipt[]> {
  const { data, error } = await client().rpc('suspended_shop_wallet_receipts', { p_shop: shop, p_code: code ?? null })
  if (error) throw error
  return data as SuspendedReceipt[]
}

export async function suspendedReceiptImage(shop: string, reference: string): Promise<string> {
  const { data, error } = await client().rpc('suspended_shop_wallet_receipts', { p_shop: shop, p_reference: reference })
  if (error || !data) throw error ?? new Error('No receipt image')
  const { mime, image } = data as { mime: string; image: string }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) throw new Error('Invalid image type')
  return `data:${mime};base64,${image}`
}
