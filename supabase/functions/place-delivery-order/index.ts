/**
 * place-delivery-order: the customer's delivery order, with the captcha checked
 * somewhere it cannot be skipped.
 *
 * The form posts here instead of calling place_delivery_order directly, and this
 * function checks the Turnstile token with Cloudflare before it does. The order
 * insert itself refuses to land without the one-use pass this function leaves
 * behind, so calling the RPC straight from the API is no way around the check.
 *
 * Nothing here is needed when the platform has no captcha keys: the customer's
 * page calls the RPC directly, and this function is never reached. verify_jwt is
 * off because the caller is a guest with no account; the order is still judged by
 * the database (prices, hours, the hourly ceiling, the pass).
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
const service = createClient(url, envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), {
  auth: { persistSession: false },
})
const anonKey = envKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: CORS })
}

/** Empty means the captcha is off: no keys, no check, no pass. */
async function captchaSecret(): Promise<string> {
  const { data } = await service.from('captcha_config').select('turnstile_secret').maybeSingle()
  return String((data as { turnstile_secret?: string } | null)?.turnstile_secret ?? '').trim()
}

async function turnstileSaysHuman(secret: string, token: string): Promise<boolean> {
  const form = new URLSearchParams({ secret, response: token })
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  })
  if (!res.ok) return false
  const out = (await res.json()) as { success?: boolean }
  return out.success === true
}

type Body = Record<string, unknown>

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Tell the shop's phone the moment the order lands, instead of leaving it to the
 * database trigger: the trigger's HTTP request waits in pg_net's queue for about a
 * second and a half before Vercel even sees it, which is the delay the owner hears.
 * The route's claim guard makes the two sends mutually exclusive, so whichever gets
 * there first sends once and the other turns into a no-op. Best effort by design: a
 * push that cannot be sent must never fail an order the customer already placed.
 */
async function alertOwner(orderId: unknown) {
  if (typeof orderId !== 'string' || !orderId) return
  try {
    const { data: cfg } = await service
      .from('push_config')
      .select('webhook_secret, site_url')
      .limit(1)
      .maybeSingle()
    const row = cfg as { webhook_secret?: string; site_url?: string } | null
    const secret = String(row?.webhook_secret ?? '').trim()
    const base = (String(row?.site_url ?? '').trim() || url).replace(/\/+$/, '')
    if (!secret) return
    await fetch(`${base}/api/push-order`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-push-secret': secret },
      body: JSON.stringify({ order_id: orderId }),
      signal: AbortSignal.timeout(4000),
    })
  } catch {
    // The trigger still has its own send; the order is already placed either way.
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  let body: Body
  try {
    body = (await req.json()) as Body
  } catch {
    return json({ error: 'invalid', message: 'Send a JSON body' }, 400)
  }

  const shopId = str(body.shop_id).trim()
  const items = Array.isArray(body.items) ? body.items : []
  if (!shopId || items.length === 0) {
    return json({ error: 'invalid', message: 'Shop and items are required' }, 400)
  }

  try {
    const secret = await captchaSecret()
    let passId: string | null = null

    if (secret) {
      const token = str(body.captcha_token).trim()
      if (!token) {
        return json({ error: 'captcha_required', message: 'Please finish the quick check and try again' }, 400)
      }
      if (!(await turnstileSaysHuman(secret, token))) {
        return json({ error: 'captcha_failed', message: 'Please finish the quick check and try again' }, 400)
      }
      const { data, error } = await service.from('captcha_passes').insert({}).select('id').single()
      if (error || !data) {
        return json({ error: 'server_error', message: 'Could not prepare the order' }, 500)
      }
      passId = String((data as { id: string }).id)
    }

    // The guest's own key, and the pass in a header the database can read: the insert
    // trigger spends it, so one pass is one order.
    const guest = createClient(url, anonKey, {
      auth: { persistSession: false },
      global: { headers: passId ? { 'x-captcha-pass': passId } : {} },
    })

    const { data, error } = await guest.rpc('place_delivery_order', {
      p_shop_id: shopId,
      p_items: items,
      p_customer_name: str(body.name),
      p_customer_phone: str(body.phone),
      p_customer_address: str(body.address),
      p_area_id: str(body.area_id),
      p_payment_method: str(body.payment) || 'cash',
      p_customer_location: (body.location as unknown) ?? null,
      p_requested_for: (body.requested_for as string | null) ?? null,
    })

    if (error) {
      // The customer's page turns these into Arabic; anything else stays generic.
      return json({ error: 'refused', message: error.message }, 400)
    }

    // Started, not awaited: the customer's page gets its confirmation immediately and
    // the alert goes out alongside the order instead of behind a queue.
    void alertOwner((data as { id?: unknown } | null)?.id)
    return json(data, 200)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error'
    return json({ error: 'server_error', message }, 500)
  }
})
