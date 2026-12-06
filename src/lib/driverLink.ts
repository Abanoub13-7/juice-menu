import { supabase } from './supabase'

/**
 * The driver's side of an online delivery order.
 *
 * The owner mints one link per order. The driver opens it with no login and sees
 * only that order. The database holds nothing but the SHA-256 of the token, so the
 * raw token is known only at the moment it is minted: if it is lost, the owner
 * mints a new link, which closes the previous one.
 */

export interface DriverLinkState {
  active: boolean
  created_at?: string
  expires_at?: string
  first_opened_at?: string | null
}

export interface DriverItem {
  name: string
  size: string | null
  quantity: number
  unit_price: number
  subtotal: number
  notes: string | null
  addons: { name?: string; price?: number }[] | null
}

export interface DriverOrder {
  display_code: string
  status: string
  shop_name: string
  shop_logo: string | null
  shop_phone: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_address: string | null
  delivery_area: string | null
  delivery_fee: number | null
  total_amount: number
  payment_method: string | null
  location: { lat?: number; lng?: number } | null
  requested_for: string | null
  expires_at: string | null
  items: DriverItem[]
}

export type DriverRefusal = 'invalid' | 'throttled' | 'not_ready' | 'not_on_the_way'

export type DriverViewResult =
  | { ok: true; order: DriverOrder }
  | { ok: false; reason: DriverRefusal; status?: string }

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export async function mintDriverLink(orderId: string): Promise<{ token: string; expires_at: string }> {
  const { data, error } = await client().rpc('create_driver_link', { p_order_id: orderId })
  if (error) throw new Error(error.message)
  return data as { token: string; expires_at: string }
}

export async function revokeDriverLink(orderId: string): Promise<number> {
  const { data, error } = await client().rpc('revoke_driver_link', { p_order_id: orderId })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

export async function driverLinkState(orderId: string): Promise<DriverLinkState> {
  const { data, error } = await client().rpc('driver_link_state', { p_order_id: orderId })
  if (error) throw new Error(error.message)
  return (data ?? { active: false }) as DriverLinkState
}

export async function driverView(token: string): Promise<DriverViewResult> {
  const { data, error } = await client().rpc('driver_link_view', { p_token: token })
  if (error) throw new Error(error.message)
  return data as DriverViewResult
}

export async function driverStart(token: string): Promise<DriverViewResult> {
  const { data, error } = await client().rpc('driver_link_start', { p_token: token })
  if (error) throw new Error(error.message)
  return data as DriverViewResult
}

export async function driverDelivered(token: string): Promise<{ ok: boolean; reason?: string; status?: string; delivered_at?: string }> {
  const { data, error } = await client().rpc('driver_link_delivered', { p_token: token })
  if (error) throw new Error(error.message)
  return data as { ok: boolean; reason?: string; status?: string; delivered_at?: string }
}

/** The link the owner sends. Same origin, so nothing about the shop or the order is in it. */
export function driverLinkUrl(token: string) {
  return `${window.location.origin}/d/${token}`
}
