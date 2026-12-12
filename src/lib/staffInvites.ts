import { supabase } from './supabase'

export type InviteRole = 'barista' | 'admin'
export type Invite = { id: string; name: string; phone: string; email: string | null; role: InviteRole; expires_at: string; claimed_email: string | null; status: 'activated' | 'revoked' | 'expired' | 'waiting' | 'invited' }
export type CreatedInvite = {
  invitationUrl: string
  activationUrl: string | null
  expires: string
  existingAccount: boolean
  activationFailed: boolean
}
function client() {
  if (!supabase) throw new Error('Supabase not configured')
  return supabase
}
/**
 * The invitation and the provider's activation link are both made on the server: the
 * activation needs the secret key, and it is the only thing that lets a person with no
 * account set a password. Nothing is emailed; the owner sends both links themselves.
 */
export async function createStaffInvite(shop: string, name: string, phone: string, role: InviteRole, email: string): Promise<CreatedInvite> {
  const { data, error } = await client().functions.invoke('staff-invite', {
    body: { shop, name, phone, role, email },
  })
  if (error || !data) {
    const context = (error as { context?: Response } | null)?.context
    const body = await context?.json().catch(() => null)
    throw new Error(body?.message ?? 'Invitation was not saved')
  }
  const payload = data as { invitation_url: string; activation_url: string | null; expires: string; existing_account?: boolean; activation_failed?: boolean }
  return {
    invitationUrl: payload.invitation_url,
    activationUrl: payload.activation_url,
    expires: payload.expires,
    existingAccount: Boolean(payload.existing_account),
    activationFailed: Boolean(payload.activation_failed),
  }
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

/** An invitation waiting for the signed-in account, found by its own confirmed email. */
export type MyInvite = {
  id: string
  shop_id: string
  name_ar: string | null
  name_en: string | null
  role: InviteRole
  created_at: string
  expires_at: string
  status: 'invited' | 'waiting' | 'activated'
}

/**
 * The invitations this account can still answer. A person who signs in on the phone
 * instead of through the WhatsApp link has no other way back to their invitation, and
 * the account's own confirmed email is what the invitation is bound to.
 */
export async function myStaffInvitations(): Promise<MyInvite[]> {
  const { data, error } = await client().rpc('my_staff_invitations')
  if (error) throw error
  return (data ?? []) as MyInvite[]
}

/** Claims it the same way the link does, and still waits for the shop owner's approval. */
export async function claimMyStaffInvitation(shop: string, id: string) {
  const { data, error } = await client().rpc('claim_my_staff_invitation', { p_shop: shop, p_id: id })
  if (error) throw error
  return data as 'waiting' | 'activated'
}
