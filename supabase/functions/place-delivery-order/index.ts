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
  const { data, error } = await service.from('captcha_config').select('turnstile_secret').maybeSingle()
  if (error) throw new Error('Could not read captcha settings')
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
      .select('webhook_secret, vapid_public_key, vapid_private_key, site_url')
      .limit(1)
      .maybeSingle()
    const row = cfg as {
      webhook_secret?: string
      vapid_public_key?: string
      vapid_private_key?: string
      site_url?: string
    } | null
    const secret = String(row?.webhook_secret ?? '').trim()
    const base = (String(row?.site_url ?? '').trim() || url).replace(/\/+$/, '')
    if (!secret) return

    // Straight to the push service from here. The webhook route adds its own cold
    // start to every alert it sends after an idle spell, and that was the last second
    // between the order and the phone.
    let webpush: typeof import('npm:web-push@3').default | null = null
    try {
      webpush = (await import('npm:web-push@3')).default
    } catch {
      webpush = null
    }

    if (!webpush) {
      // The library did not load in this runtime: fall back to the route that has
      // always sent these rather than lose the alert.
      await service.rpc('push_trace_log', { p_order_id: orderId, p_hop: 'route_fallback' })
      await fetch(`${base}/api/push-order`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-push-secret': secret },
        body: JSON.stringify({ order_id: orderId }),
        signal: AbortSignal.timeout(4000),
      })
      return
    }

    // The same claim guard the route uses: one order rings once, whichever path
    // reaches the push service first.
    const { data: claim } = await service.rpc('push_claim_order', { p_secret: secret, p_order_id: orderId })
    const taken = claim as {
      first?: boolean
      code?: string
      total?: number
      shop_id?: string
      channel?: string | null
      table_number?: number | null
    } | null
    if (!taken?.first) return

    const { data: subs } = await service.rpc('push_subscriptions_for_shop', {
      p_secret: secret,
      p_shop_id: taken.shop_id,
    })
    const devices = (subs as { endpoint: string; p256dh: string; auth: string }[] | null) ?? []
    if (!devices.length) return

    const publicKey = String(row?.vapid_public_key ?? '')
    const privateKey = String(row?.vapid_private_key ?? '')
    if (!publicKey || !privateKey) return
    webpush.setVapidDetails('mailto:abanoub@adminjuice.app', publicKey, privateKey)

    const kind = taken.channel === 'delivery'
      ? 'أونلاين'
      : taken.table_number != null
        ? `طاولة ${taken.table_number}`
        : 'طاولة'
    const payload = JSON.stringify({
      title: taken.channel === 'delivery' ? 'طلب أونلاين جديد' : 'طلب جديد',
      body: `${taken.code} · ${Number(taken.total).toLocaleString('en-US')} ج.م · ${kind}`,
      url: taken.channel === 'delivery'
        ? `${base}/s/${taken.shop_id}/admin/orders?focus=${orderId}`
        : `${base}/s/${taken.shop_id}/barista?focus=${orderId}`,
      tag: `order-${orderId}`,
    })

    let sent = 0
    for (const device of devices) {
      try {
        await webpush.sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
          { urgency: 'high', TTL: 3600, headers: { Urgency: 'high' } },
        )
        sent += 1
      } catch (error) {
        const status = (error as { statusCode?: number })?.statusCode
        if (status === 404 || status === 410) {
          // The push service dropped this endpoint. Marked, not deleted: the phone
          // reads the mark on its next console load and takes a new subscription.
          await service.rpc('push_prune_endpoint', { p_secret: secret, p_endpoint: device.endpoint })
        }
      }
    }

    await service.rpc('push_trace_log', { p_order_id: orderId, p_hop: 'fcm_accepted' })
    // Nothing reached the push service: said out loud, so a silent phone is a row
    // in the trace instead of a mystery.
    if (!sent) await service.rpc('push_trace_log', { p_order_id: orderId, p_hop: 'fcm_refused' })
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
    if (body.action === 'reserve_wallet') {
      const token = str(body.reservation_token)
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
        return json({ error: 'invalid' }, 400)
      }
      // Recover a committed reservation after a lost response without spending a second challenge.
      const existing = await service.rpc('wallet_reservation_view', { p_shop: shopId, p_token: token })
      if (existing.error) return json({ error: 'server_error' }, 500)
      if (existing.data) return json(existing.data)
      const secret = await captchaSecret()
      if (secret && !(str(body.captcha_token) && await turnstileSaysHuman(secret, str(body.captcha_token)))) {
        return json({ error: 'captcha_failed', message: 'Please finish the quick check and try again' }, 400)
      }
      const { data, error } = await service.rpc('reserve_wallet_order', {
        p_shop: shopId, p_token: token, p_items: items, p_name: str(body.name), p_phone: str(body.phone),
        p_address: str(body.address), p_area: str(body.area_id), p_location: body.location ?? null,
        p_requested: body.requested_for ?? null, p_channel: str(body.channel),
      })
      if (error?.code === 'P0001') return json({ error: 'refused', message: error.message }, 400)
      if (error) {
        console.error('wallet reservation failed', error.code)
        return json({ error: 'server_error' }, 500)
      }
      return json(data)
    }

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
        console.error('captcha pass insert failed', error)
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
      // The picture of a wallet transfer, already uploaded by the guest's page. The
      // database refuses a Vodafone Cash order without it, so it travels with the order
      // through this function and not around it.
      p_payment_proof: str(body.payment_proof) || null,
    })

    if (error) {
      // A business refusal is the database's own raise (SQLSTATE P0001) and the page
      // turns its text into Arabic. Anything else is an internal fault - a missing
      // grant, a constraint, a typo in a call - and its text is not the caller's to
      // read: it goes to the log and the caller gets a generic answer.
      if (error.code === 'P0001') return json({ error: 'refused', message: error.message }, 400)
      console.error('place_delivery_order failed unexpectedly', error)
      return json({ error: 'server_error', message: 'Could not place the order' }, 500)
    }

    // Started, not awaited: the customer's page gets its confirmation immediately and
    // the alert goes out alongside the order instead of behind a queue.
    void alertOwner((data as { id?: unknown } | null)?.id)
    return json(data, 200)
  } catch (err) {
    // Checklist 18: the exception's own text can name tables, keys and environment;
    // it belongs in the function log, not in the answer to whoever called.
    console.error('place-delivery-order threw', err)
    return json({ error: 'server_error', message: 'Could not place the order' }, 500)
  }
})
