/**
 * create-shop: creates a shop, its first owner login and a copy of another
 * shop's menu, in one call, for the platform owner only.
 *
 * Deployed automatically from the repository by the Supabase GitHub
 * integration when supabase/config.toml declares it (see
 * supabase/config.toml.additions). The secret key is never in this file and
 * never reaches the browser: it comes from the function's own environment,
 * where Supabase provides SUPABASE_SERVICE_ROLE_KEY by default.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleCreateShop, type Deps, type ShopInput } from './handler.ts'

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
      // fall through to the error below
    }
  }
  throw new Error(`${single} is not available in this function`)
}

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')
const anonKey = envKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')

const service = createClient(url, serviceKey, { auth: { persistSession: false } })
const anon = createClient(url, anonKey, { auth: { persistSession: false } })

/** 20 characters, no look-alikes (0/O, 1/l/I), always mixed. */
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
  // shuffle so the first three are not always letter/digit/symbol
  for (let i = out.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out.join('')
}

const deps: Deps = {
  async getUser(jwt) {
    const { data, error } = await anon.auth.getUser(jwt)
    if (error || !data.user) return null
    return { id: data.user.id }
  },
  async isPlatformAdmin(userId) {
    const { data, error } = await service
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()
    return !error && Boolean(data)
  },
  async createUser(email, password) {
    const { data, error } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (error || !data.user) return { error: error?.message ?? 'Could not create the login' }
    return { id: data.user.id }
  },
  async deleteUser(userId) {
    await service.auth.admin.deleteUser(userId)
  },
  async shopCreate(input: ShopInput, jwt: string) {
    // shop_create starts with assert_platform_admin(), which reads auth.uid(). The service
    // client has no user identity (its key carries no `sub`), so the call goes through a
    // client that carries the caller's own token and the guard sees the real person.
    const asUser = createClient(url, anonKey, {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    })
    const { data, error } = await asUser.rpc('shop_create', {
      p_shop_id: input.shop_id,
      p_name_ar: input.name_ar,
      p_name_en: input.name_en ?? null,
      p_phone: input.phone ?? null,
      p_address: input.address ?? null,
      p_copy_from: input.copy_from ?? null,
      p_owner_email: input.owner_email,
    })
    if (error) return { ok: false, error: error.message }
    return { ok: true, data }
  },
  makePassword,
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'method_not_allowed' }), { status: 405, headers: CORS })
  }

  const auth = req.headers.get('Authorization') ?? ''
  const jwt = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null

  let body: unknown = null
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'invalid', message: 'Send a JSON body' }), { status: 400, headers: CORS })
  }

  try {
    const result = await handleCreateShop(body, jwt, deps)
    return new Response(JSON.stringify(result.body), { status: result.status, headers: CORS })
  } catch (err) {
    // never include the password or the request body in an error
    const message = err instanceof Error ? err.message : 'Unexpected error'
    return new Response(JSON.stringify({ error: 'server_error', message }), { status: 500, headers: CORS })
  }
})
