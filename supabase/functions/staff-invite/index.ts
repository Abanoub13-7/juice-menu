/**
 * staff-invite: the owner invites a person, and the provider mints their activation link.
 *
 * The invitation row is written by the database through the caller's own token, so the
 * shop, the role, the phone and the email all go through the rules that already exist:
 * only the owner of a serving shop, one live invitation per number, an expiring one-use
 * token. What needs the secret key is the provider's own admin invite, which produces a
 * link without sending mail. That link is handed back to the owner to copy or send on
 * WhatsApp; nothing here emails anybody, and no platform admin is involved.
 *
 * The link only lets the person set a password. It grants no shop: the invitation still
 * waits for the owner's approval before any membership exists.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function envKey(single: string, group: string): string {
  const direct = Deno.env.get(single)
  if (direct) return direct
  const grouped = Deno.env.get(group)
  if (grouped) {
    try {
      const parsed = JSON.parse(grouped) as Record<string, string>
      if (parsed.default) return parsed.default
    } catch {
      // fall through to the error below
    }
  }
  throw new Error(`${single} is not available in this function`)
}

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')
const anonKey = envKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')
const service = createClient(url, serviceKey, { auth: { persistSession: false } })

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: CORS })
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Where the guest app lives, so the activation link opens this site and not the provider. */
async function appOrigin(requested: string): Promise<string> {
  const { data } = await service.from('push_config').select('site_url').maybeSingle()
  const configured = String((data as { site_url?: string } | null)?.site_url ?? '').trim()
  if (configured) return configured.replace(/\/+$/, '')
  if (/^https:\/\/[a-z0-9.-]+$/i.test(requested)) return requested
  throw new Error('No site url is configured')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const auth = req.headers.get('Authorization') ?? ''
  const jwt = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
  if (!jwt) return json({ error: 'unauthenticated', message: 'Sign in first' }, 401)

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return json({ error: 'invalid', message: 'Send a JSON body' }, 400)
  }

  const shop = str(body.shop).trim()
  const name = str(body.name).trim()
  const phone = str(body.phone).trim()
  const email = str(body.email).trim().toLowerCase()
  const role = str(body.role).trim()
  if (!shop || !name || !phone || !email || !role) {
    return json({ error: 'invalid', message: 'Name, phone, email and role are required' }, 400)
  }

  try {
    const asUser = createClient(url, anonKey, {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    })
    const { data: who, error: whoError } = await asUser.auth.getUser()
    if (whoError || !who.user) return json({ error: 'unauthenticated', message: 'Sign in first' }, 401)

    // The invitation itself goes through the database, with the owner's own token.
    const token = crypto.randomUUID()
    const { data: expires, error: inviteError } = await asUser.rpc('create_staff_invitation', {
      p_shop: shop,
      p_name: name,
      p_phone: phone,
      p_role: role,
      p_token: token,
      p_email: email,
    })
    if (inviteError) {
      // A business refusal is the database's own sentence; the page shows it in Arabic.
      if (inviteError.code === 'P0001') return json({ error: 'refused', message: inviteError.message }, 400)
      console.error('create_staff_invitation failed', inviteError.code)
      return json({ error: 'server_error', message: 'Could not save the invitation' }, 500)
    }

    const origin = await appOrigin(str(req.headers.get('Origin')))
    const invitationUrl = `${origin}/s/${encodeURIComponent(shop)}/staff-invite#${token}`

    // The provider makes the activation link without sending anything. An address that
    // already has an account needs no activation at all: that person signs in and claims.
    const { data: link, error: linkError } = await service.auth.admin.generateLink({
      type: 'invite',
      email,
      options: { redirectTo: `${origin}/staff-activation` },
    })
    if (linkError) {
      const already = /already|exists|registered/i.test(linkError.message)
      if (already) {
        return json({ invitation_url: invitationUrl, expires, activation_url: null, existing_account: true })
      }
      console.error('generateLink failed', linkError.message)
      return json({ invitation_url: invitationUrl, expires, activation_url: null, activation_failed: true })
    }
    const hashed = String((link as { properties?: { hashed_token?: string } } | null)?.properties?.hashed_token ?? '')
    if (!hashed) {
      return json({ invitation_url: invitationUrl, expires, activation_url: null, activation_failed: true })
    }
    return json({
      invitation_url: invitationUrl,
      expires,
      activation_url: `${origin}/staff-activation#token_hash=${encodeURIComponent(hashed)}&type=invite`,
      existing_account: false,
    })
  } catch (err) {
    console.error('staff-invite threw', err instanceof Error ? err.message : 'unknown')
    return json({ error: 'server_error', message: 'Could not prepare the invitation' }, 500)
  }
})
