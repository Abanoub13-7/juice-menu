/**
 * platform-reset-password: sets a new password for a shop owner (or for the platform
 * admin himself) and ends every session that was still holding a refresh token.
 *
 * The old password is never shown and cannot be: only its hash exists. This function
 * replaces it, returns the new one exactly once, and signs the person out everywhere.
 *
 * Caller must be in platform_admins. The target must be a member of a shop, or the
 * caller's own account.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': 'https://juice-menu-eight.vercel.app',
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
      // fall through
    }
  }
  throw new Error(`${single} is not available in this function`)
}

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')
const anonKey = envKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')

const service = createClient(url, serviceKey, { auth: { persistSession: false } })
const anon = createClient(url, anonKey, { auth: { persistSession: false } })

/** 20 characters, no look-alikes, always mixed. */
function makePassword(): string {
  const letters = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  const symbols = '!@#%^*-_'
  const all = letters + digits + symbols
  const bytes = new Uint32Array(20)
  crypto.getRandomValues(bytes)
  const pick = (set: string, n: number) => set[n % set.length]
  const out = [pick(letters, bytes[0]), pick(digits, bytes[1]), pick(symbols, bytes[2])]
  for (let i = 3; i < 20; i++) out.push(pick(all, bytes[i]))
  for (let i = out.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out.join('')
}

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: CORS })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })

  const auth = req.headers.get('Authorization') ?? ''
  const jwt = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null
  if (!jwt) return json(401, { error: 'unauthorized', message: 'Sign in first' })

  const { data: callerData, error: callerError } = await anon.auth.getUser(jwt)
  if (callerError || !callerData.user) return json(401, { error: 'unauthorized', message: 'Sign in first' })
  const caller = callerData.user

  const { data: adminRow } = await service
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', caller.id)
    .maybeSingle()
  if (!adminRow) return json(403, { error: 'forbidden', message: 'This account cannot do that' })

  let body: { email?: unknown } = {}
  try {
    body = (await req.json()) as { email?: unknown }
  } catch {
    return json(400, { error: 'invalid', message: 'Send a JSON body' })
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!email) return json(400, { error: 'bad_email', message: 'Enter the account email' })

  // Resolve the account by email. The admin list is small; a filter keeps this to one page.
  let targetId: string | null = null
  let targetEmail = ''
  for (let page = 1; page <= 5 && !targetId; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 200 })
    if (error) return json(500, { error: 'lookup_failed', message: error.message })
    const hit = data.users.find((u) => (u.email ?? '').toLowerCase() === email)
    if (hit) {
      targetId = hit.id
      targetEmail = hit.email ?? email
    }
    if (data.users.length < 200) break
  }
  if (!targetId) return json(404, { error: 'not_found', message: 'No account with that email' })

  // The target must belong to a shop, or be the caller himself.
  if (targetId !== caller.id) {
    const { data: membership, error: memberError } = await service
      .from('shop_members')
      .select('shop_id')
      .eq('user_id', targetId)
      .limit(1)
      .maybeSingle()
    if (memberError) return json(500, { error: 'lookup_failed', message: memberError.message })
    if (!membership) return json(403, { error: 'not_a_member', message: 'That account does not belong to a shop' })
  }

  const password = makePassword()
  const { error: updateError } = await service.auth.admin.updateUserById(targetId, { password })
  if (updateError) return json(500, { error: 'reset_failed', message: updateError.message })

  const { error: revokeError } = await service.rpc('platform_revoke_sessions', { p_user_id: targetId })

  return json(200, {
    email: targetEmail,
    password,
    password_notice: 'كلمة المرور دي بتظهر مرة واحدة. انسخها وابعتها لصاحب الحساب دلوقتي.',
    sessions_revoked: !revokeError,
    sessions_warning: revokeError ? 'كلمة المرور اتغيرت، لكن الجلسات القديمة ممكن تفضل شغالة لحد ساعة.' : null,
  })
})
