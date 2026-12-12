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

export async function sendWalletReceipt(shop: string, token: string, file: File): Promise<WalletReservation> {
  const encoded = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
  const { data, error } = await client().rpc('submit_wallet_receipt', {
    p_shop: shop, p_token: token, p_type: file.type, p_base64: encoded,
  })
  if (error || !data) throw error ?? new Error('Receipt was not recorded')
  return data as WalletReservation
}

export type ShopReceipt = { reference: string; code: string; order_id: string | null; late: boolean; total: number; phone: string }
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

export type SuspendedReceipt = Pick<ShopReceipt, 'reference' | 'code' | 'late' | 'total' | 'phone'> & { currency: string | null; received_at: string }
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
