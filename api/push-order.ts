/**
 * POST /api/push-order  ->  ring the staff phone for one online order.
 *
 * Called by the database, not by a browser: a trigger on a new delivery order posts
 * here with a shared secret in `x-push-secret`. There is no signed-in user, so the
 * secret is the whole authorization, and every function this route calls checks it
 * again in the database before answering.
 *
 * Every new order rings it, a table order and an online order alike: one alert path
 * for the whole shop, the same one the console's own notice uses.
 *
 * The payload is deliberately thin because it lands on a lock screen: the order code,
 * the total and which kind of order it is, nothing about the customer. Where the tap
 * lands is the one thing that differs by kind: an online order opens the review card
 * ready to confirm, a table order opens the board on that order.
 */

import webpush from 'web-push'

export const config = { maxDuration: 30 }

const SITE = 'https://juice-menu-eight.vercel.app'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function env() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  return { url, anon }
}

async function rpc<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { url, anon } = env()
  if (!url || !anon) throw new Error('supabase-not-configured')
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: anon, authorization: `Bearer ${anon}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`rpc ${name} ${response.status}`)
  const text = await response.text()
  return (text ? JSON.parse(text) : null) as T
}

type Claim = {
  first: boolean
  code: string
  total: number
  shop_id: string
  channel: string | null
  table_number: number | null
} | null
type Sub = { endpoint: string; p256dh: string; auth: string }
type Vapid = { public_key: string; private_key: string } | null

async function handle(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method-not-allowed' }, 405)

  const secret = request.headers.get('x-push-secret') ?? ''
  if (!secret) return json({ error: 'unauthorized' }, 401)

  let body: { order_id?: unknown }
  try {
    body = (await request.json()) as { order_id?: unknown }
  } catch {
    return json({ error: 'bad-json' }, 400)
  }
  const orderId = typeof body?.order_id === 'string' ? body.order_id : ''
  if (!orderId) return json({ error: 'order_id-required' }, 400)

  try {
    const claim = await rpc<Claim>('push_claim_order', { p_secret: secret, p_order_id: orderId })
    // A wrong secret answers null, exactly like a missing order: nothing to learn here.
    if (!claim) return json({ error: 'unauthorized' }, 401)
    if (!claim.first) return json({ skipped: 'already-sent' })

    const vapid = await rpc<Vapid>('push_vapid', { p_secret: secret })
    if (!vapid) return json({ error: 'unauthorized' }, 401)

    const subscriptions = (await rpc<Sub[]>('push_subscriptions_for_shop', {
      p_secret: secret,
      p_shop_id: claim.shop_id,
    })) ?? []
    if (!subscriptions.length) return json({ sent: 0, pruned: 0, failed: 0, note: 'no-subscriptions' })

    webpush.setVapidDetails('mailto:abanoub@adminjuice.app', vapid.public_key, vapid.private_key)

    const kind = claim.channel === 'delivery'
      ? 'أونلاين'
      : claim.table_number != null
        ? `طاولة ${claim.table_number}`
        : 'طاولة'
    // An online order is confirmed from the review page; a table order is already on
    // the board, so its tap goes straight there with that order in view.
    const url = claim.channel === 'delivery'
      ? `${SITE}/s/${claim.shop_id}/admin/orders?focus=${orderId}`
      : `${SITE}/s/${claim.shop_id}/barista?focus=${orderId}`

    const payload = JSON.stringify({
      title: claim.channel === 'delivery' ? 'طلب أونلاين جديد' : 'طلب جديد',
      body: `${claim.code} · ${Number(claim.total).toLocaleString('en-US')} ج.م · ${kind}`,
      url,
      tag: `order-${orderId}`,
    })

    let sent = 0
    let pruned = 0
    let failed = 0
    for (const subscription of subscriptions) {
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          // High urgency tells the push service to deliver right away instead of
          // batching it for a phone it thinks is asleep. One hour of TTL: an order
          // alert that arrives tomorrow is worse than no alert.
          { urgency: 'high', TTL: 3600, headers: { Urgency: 'high' } },
        )
        sent += 1
      } catch (error) {
        const status = (error as { statusCode?: number })?.statusCode
        if (status === 404 || status === 410) {
          // The device is gone: drop it instead of ringing a dead endpoint forever.
          await rpc<void>('push_prune_endpoint', { p_secret: secret, p_endpoint: subscription.endpoint }).catch(() => undefined)
          pruned += 1
        } else {
          failed += 1
        }
      }
    }

    // Stamped before the response: this is the moment the push service took the alert,
    // and everything after it belongs to the phone.
    await rpc<void>('push_trace_log', { p_order_id: orderId, p_hop: 'fcm_accepted' }).catch(() => undefined)
    // Nothing reached the push service: said out loud, so a silent phone is a row in
    // the trace instead of a mystery.
    if (!sent) await rpc<void>('push_trace_log', { p_order_id: orderId, p_hop: 'fcm_refused' }).catch(() => undefined)

    return json({ sent, pruned, failed })
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'unknown' }, 500)
  }
}

/**
 * `{ fetch }`, not a bare function: the Node runtime reads a bare default export as the
 * old (req, res) form, ignores the returned Response and lets the request hang until the
 * platform times it out.
 */
export default { fetch: handle }
