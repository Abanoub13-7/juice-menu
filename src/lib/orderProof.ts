/**
 * The picture a wallet payment carries.
 *
 * A Vodafone Cash order is money the guest has already sent, so the order carries the
 * photograph of that transfer and the database refuses it without one. The file goes
 * to a private bucket under the shop's own folder; the order keeps only the path, and
 * the board reads it back through a short-lived signed link, so the picture never has
 * a public address.
 */
import { supabase } from './supabase'

export const ORDER_PROOF_BUCKET = 'order-proofs'
const MAX_BYTES = 8 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

/** What is wrong with the picture the guest picked, or null when it is usable. */
export function proofFileProblem(file: File): string | null {
  if (!TYPES.includes(file.type)) return 'الصورة لازم تكون JPG أو PNG'
  if (file.size > MAX_BYTES) return 'الصورة كبيرة — خليها أقل من 8 ميجا'
  return null
}

/** Uploads the picture and hands back the path the order keeps. */
export async function uploadOrderProof(shopId: string, file: File): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured')
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${shopId}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage
    .from(ORDER_PROOF_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw new Error(error.message)
  return path
}

export interface OrderProof {
  id: string
  path: string
  method: string
  /** A signed link that lives for fifteen minutes, or null when it could not be made. */
  url: string | null
}

/**
 * The proofs of the orders on the board, keyed by order id. The orders table is closed
 * to shop accounts, so the paths come from a function that checks the caller belongs to
 * the shop, and the links are signed for this visit only.
 */
export async function getOrderProofs(orderIds: string[]): Promise<Record<string, OrderProof>> {
  if (!supabase || orderIds.length === 0) return {}
  try {
    const { data, error } = await supabase.rpc('list_order_payment_proofs', { p_order_ids: orderIds.slice(0, 200) })
    if (error || !data) return {}
    const rows = data as { id: string; channel: string | null; payment_method: string | null; payment_proof_path: string | null }[]
    const paths = rows.map((row) => row.payment_proof_path).filter((path): path is string => Boolean(path))
    const signed = new Map<string, string>()
    if (paths.length) {
      const { data: urls } = await supabase.storage.from(ORDER_PROOF_BUCKET).createSignedUrls(paths, 900)
      for (const item of (urls ?? []) as { path: string | null; signedUrl: string | null }[]) {
        if (item.path && item.signedUrl) signed.set(item.path, item.signedUrl)
      }
    }
    const out: Record<string, OrderProof> = {}
    for (const row of rows) {
      if (!row.payment_proof_path) continue
      out[row.id] = {
        id: row.id,
        path: row.payment_proof_path,
        method: row.payment_method ?? 'vodafone_cash',
        url: signed.get(row.payment_proof_path) ?? null,
      }
    }
    return out
  } catch {
    return {}
  }
}

export interface OrderPaymentMethod {
  id: string
  method: string
}

/**
 * Which orders were paid by wallet, without the picture. This is what the barista's
 * board is allowed to know: that the money was sent, never the transfer itself. The
 * picture belongs to the cashier who checks the money, so the board asks this instead.
 */
export async function getOrderPaymentMethods(orderIds: string[]): Promise<Record<string, OrderPaymentMethod>> {
  if (!supabase || orderIds.length === 0) return {}
  try {
    const { data, error } = await supabase.rpc('list_order_payment_methods', { p_order_ids: orderIds.slice(0, 200) })
    if (error || !data) return {}
    const rows = data as { id: string; channel: string | null; payment_method: string | null }[]
    const out: Record<string, OrderPaymentMethod> = {}
    for (const row of rows) {
      if (!row.payment_method) continue
      out[row.id] = { id: row.id, method: row.payment_method }
    }
    return out
  } catch {
    return {}
  }
}
