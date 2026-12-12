import { supabase } from './supabase'

/**
 * The receipts a shop sends to pay the platform for its subscription.
 *
 * This is not how a guest pays for a juice: an online order is cash, on delivery or at
 * the shop, and the app never asks a customer for a transfer. These rows are a shop owner
 * paying the platform owner for the plan, read by the platform's billing screens and by a
 * suspended shop's own receipt page.
 */
export type SuspendedReceipt = {
  reference: string
  code: string
  late: boolean
  total: number
  phone: string
  needs_attention?: boolean
  currency: string | null
  received_at: string
}

function client() {
  if (!supabase) throw new Error('Supabase not configured')
  return supabase
}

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
