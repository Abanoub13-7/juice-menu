/**
 * sign-in: password sign-in for the console, with a per-account lockout.
 *
 * The password never goes straight from the browser to the auth service, because a
 * limit the browser enforces is a limit an attacker skips. This function does the
 * password grant itself, counts the failures against that one account, and answers
 * with how long the caller has to wait. Four wrong passwords are free; from the
 * fifth the wait starts at a minute, doubles, and stops at fifteen, so an account
 * is never locked for good.
 *
 * A correct password always wins: it clears the counter, and it is checked before
 * the lockout answer only when the lock has expired.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

/** The shop's own site, plus a local build for testing: the browser refuses a
 *  cross-origin answer without this, and a wrong origin is the only thing at stake -
 *  the password is checked here, not by the origin. */
const ORIGINS = new Set(['https://juice-menu-eight.vercel.app', 'http://localhost:4173'])
const corsFor = (req: Request) => {
  const origin = req.headers.get('origin') ?? ''
  const allowed = ORIGINS.has(origin) ? origin : 'https://juice-menu-eight.vercel.app'
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    Vary: 'Origin',
  }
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
const anonKey = envKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')
const service = createClient(url, envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), {
  auth: { persistSession: false },
})

const json = (body: unknown, status: number, req: Request) => new Response(JSON.stringify(body), { status, headers: corsFor(req) })
const delayFor = (failures: number) => {
  if (failures < 5) return 0
  if (failures === 5) return 60
  if (failures === 6) return 120
  if (failures === 7) return 240
  if (failures === 8) return 480
  return 900
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsFor(req) })
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: corsFor(req) })

  let email = ''
  let password = ''
  let captchaToken = ''
  try {
    const body = (await req.json()) as { email?: string; password?: string; captcha_token?: string }
    email = String(body.email ?? '').trim().toLowerCase()
    password = String(body.password ?? '')
    captchaToken = String(body.captcha_token ?? '')
  } catch {
    return json({ error: 'bad_request' }, 400, req)
  }
  if (!email || !password || email.length > 320) return json({ error: 'bad_request' }, 400, req)

  const now = Date.now()
  const { data: row } = await service
    .from('login_lockouts')
    .select('email, failures, last_failure_at, locked_until')
    .eq('email', email)
    .maybeSingle()

  // A day without a failure starts the count again.
  const stale = row?.last_failure_at ? now - new Date(row.last_failure_at).getTime() > 24 * 60 * 60 * 1000 : false
  const failures = row && !stale ? Number(row.failures) : 0
  const lockedUntil = row?.locked_until && !stale ? new Date(row.locked_until).getTime() : 0
  if (lockedUntil > now) {
    return json({ error: 'locked', retry_after: Math.ceil((lockedUntil - now) / 1000) }, 429, req)
  }

  // The token from the page goes on to the auth service in the field it expects. Without
  // this the console's own login would fail the moment the project turns CAPTCHA on, and
  // with it the password grant is checked by Cloudflare before it is checked here.
  const grant = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      ...(captchaToken ? { gotrue_meta_security: { captcha_token: captchaToken } } : {}),
    }),
  })
  const payload = await grant.json().catch(() => ({}))

  if (grant.ok && payload.access_token) {
    if (row) await service.from('login_lockouts').delete().eq('email', email)
    return json({
      access_token: payload.access_token,
      refresh_token: payload.refresh_token,
      expires_in: payload.expires_in,
      token_type: payload.token_type,
      user: payload.user,
    }, 200, req)
  }

  // A captcha the auth service refused is not a wrong password: it must not count toward
  // the lockout, and the page has to draw a fresh check rather than tell him his password
  // is wrong.
  const captchaRefused = typeof payload?.error_code === 'string' && payload.error_code.includes('captcha')
  if (captchaRefused) return json({ error: 'captcha_failed' }, 400, req)

  const next = failures + 1
  const wait = delayFor(next)
  await service.from('login_lockouts').upsert({
    email,
    failures: next,
    first_failure_at: stale || !row ? new Date(now).toISOString() : row.first_failure_at,
    last_failure_at: new Date(now).toISOString(),
    locked_until: wait > 0 ? new Date(now + wait * 1000).toISOString() : null,
  }, { onConflict: 'email' })

  if (wait > 0) return json({ error: 'locked', retry_after: wait }, 429, req)
  return json({ error: 'bad_credentials', attempts_left: 5 - next }, 401, req)
})
