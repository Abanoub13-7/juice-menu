import { supabase } from './supabase'

export type InviteRole = 'barista' | 'admin'
export type Invite = { id: string; name: string; phone: string; role: InviteRole; expires_at: string; claimed_email: string | null; status: 'activated' | 'revoked' | 'expired' | 'waiting' | 'invited' }
function client() {
  if (!supabase) throw new Error('Supabase not configured')
  return supabase
}
export async function createStaffInvite(shop: string, name: string, phone: string, role: InviteRole) {
  const token = crypto.randomUUID()
  const { data, error } = await client().rpc('create_staff_invitation', { p_shop: shop, p_name: name, p_phone: phone, p_role: role, p_token: token })
  if (error || !data) throw error ?? new Error('Invitation was not saved')
  const url = new URL(`/s/${encodeURIComponent(shop)}/staff-invite`, window.location.origin)
  url.hash = token
  return { url: url.href, expires: String(data) }
}
export async function listStaffInvites(shop: string): Promise<Invite[]> {
  const { data, error } = await client().rpc('list_staff_invitations', { p_shop: shop })
  if (error) throw error
  return (data ?? []) as Invite[]
}
export async function decideStaffInvite(shop: string, id: string, approve: boolean) {
  const { error } = await client().rpc('decide_staff_invitation', { p_shop: shop, p_id: id, p_approve: approve })
  if (error) throw error
}
export async function claimStaffInvite(shop: string, token: string) {
  const { data, error } = await client().rpc('claim_staff_invitation', { p_shop: shop, p_token: token })
  if (error) throw error
  return data as 'waiting' | 'activated'
}
