import { supabase } from './supabase'
import { getActiveShopId } from './shop'

/**
 * Web Push for the console: the phone rings when an online order arrives, even with
 * the site closed.
 *
 * The browser only ever holds the public VAPID key below. The private one stays in
 * the database and is read by the route that sends, so nothing here can sign as the
 * server. The subscription itself is one row per device per shop, owned by the user
 * who created it; the database refuses a row for a shop the user is not a member of.
 */

export const VAPID_PUBLIC_KEY =
  'BIj97_WO2Oh_4cfvOllbORTVnUCJ078gw27mL93pzJ0ATGFWHNWjLUd3VzhEJH8uVn0MOVWPx-EwILSfuO0Hh5o'

export type PushState =
  | 'unsupported' // no service worker or no Push API
  | 'ios-install' // an iPhone that is not running as an installed app
  | 'denied' // the browser is blocking notifications for this site
  | 'prompt-blocked' // the browser never asked: no permission prompt appeared
  | 'subscribed' // on, and this device is registered
  | 'off' // allowed, but this device is not registered
  | 'checking'

function supported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

/** iOS only delivers push to a site that was added to the Home Screen. Saying so is
 *  the difference between "it does not work" and "add it first". */
export function needsHomeScreenInstall(): boolean {
  if (typeof window === 'undefined') return false
  const ua = navigator.userAgent
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (!isIos) return false
  const standalone =
    (navigator as unknown as { standalone?: boolean }).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches
  return !standalone
}

function keyBytes(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const normalised = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(normalised)
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index)
  return bytes
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/')
  // pushManager.subscribe() needs an active worker, not merely a registered one: a
  // registration that is still installing or waiting throws InvalidStateError. The
  // browser on a phone can sit in that state for a while after the page appears, so
  // wait for it instead of handing back a registration that cannot subscribe.
  if (existing?.active) return existing
  if (!existing) {
    const created = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    await withTimeout(navigator.serviceWorker.ready, 8000)
    // Ask for a newer worker on every console load. The browser's own check can be a day
    // apart, and a fix inside the worker is worthless on a phone nobody reloads by hand.
    void created.update().catch(() => undefined)
    return created
  }
  await withTimeout(navigator.serviceWorker.ready, 8000)
  return (await navigator.serviceWorker.getRegistration('/')) ?? existing
}

async function currentUserId(): Promise<string> {
  const { data } = await supabase!.auth.getUser()
  const id = data?.user?.id
  if (!id) throw new Error('no-session')
  return id
}

/**
 * The permission question, with a deadline.
 *
 * A browser can leave `requestPermission()` pending forever: Samsung Internet does it when
 * the browser app itself has no notification permission from Android, and the prompt it
 * would show can never appear. Without a deadline the control spins for good and the
 * person is told nothing, which is exactly what "it does not work at all" looks like.
 */
const PERMISSION_MS = 15000
function requestPermission(): Promise<NotificationPermission> {
  return Promise.race([
    Notification.requestPermission(),
    new Promise<NotificationPermission>((resolve) => window.setTimeout(() => resolve('default'), PERMISSION_MS)),
  ]).catch(() => 'default' as NotificationPermission)
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms)),
  ]).catch(() => null)
}

/**
 * The device's own subscription, read the way the browser keeps it: from the
 * registration if it is already there, otherwise once the worker is active. A
 * reload can land before the worker is ready, and reading too early is what made
 * the control look off after every reload.
 */
async function currentSubscription(): Promise<PushSubscription | null> {
  const existing = await navigator.serviceWorker.getRegistration('/')
  // No worker at all: this browser has never subscribed here, so the answer is
  // already known and the control does not have to wait for anything.
  if (!existing) return null
  const found = await existing.pushManager.getSubscription()
  if (found) return found
  // A worker that is installing or waiting: wait for it to take over, then ask again.
  const ready = await withTimeout(navigator.serviceWorker.ready, 4000)
  if (!ready) return null
  return ready.pushManager.getSubscription()
}

/** One row per device: the endpoint is the key, so a rotated endpoint is a new row
 *  and the old one is left for the sender to mark when the push service says 404. */
async function saveSubscription(subscription: PushSubscription, shopId: string, userId: string): Promise<void> {
  const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
  const endpoint = json.endpoint
  const p256dh = json.keys?.p256dh
  const auth = json.keys?.auth
  if (!endpoint || !p256dh || !auth) throw new Error('incomplete-subscription')
  const { error } = await supabase!.from('push_subscriptions').upsert(
    {
      endpoint,
      p256dh,
      auth,
      shop_id: shopId,
      user_id: userId,
      last_seen: new Date().toISOString(),
      user_agent: navigator.userAgent.slice(0, 120),
      // A row that is being saved is a row this device says is live. A dead one is
      // handled by rotating the subscription, never by saving it again.
      dead_at: null,
    },
    { onConflict: 'endpoint' },
  )
  if (error) throw new Error(error.message)
}

/**
 * Throws away this browser's push subscription and takes a fresh one.
 *
 * A subscription can die at the push service while the browser still holds it: the
 * site's data is cleared, the token expires, Chrome hands out a new one. Nothing on
 * the phone notices, so the console used to keep saving the same dead endpoint and the
 * next order rang nowhere. The sender marks the endpoint dead, and this is what turns
 * that mark into a working alert again.
 */
async function rotateSubscription(userId: string, shopId: string): Promise<boolean> {
  const reg = await registration()
  const stale = await reg.pushManager.getSubscription()
  if (stale) await stale.unsubscribe().catch(() => undefined)
  const fresh = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) as unknown as BufferSource,
  })
  await saveSubscription(fresh, shopId, userId)
  if (stale) {
    await supabase!.from('push_subscriptions').delete().eq('endpoint', stale.endpoint).eq('user_id', userId)
  }
  return true
}

/**
 * Whether this device will actually ring.
 *
 * Granted permission alone is not the answer, and a stored row alone is not either:
 * the browser's own subscription is the thing that receives, and the row is what the
 * sender reads. So: wait for the subscription, wait for the stored session (a query
 * sent before it is restored goes out anonymous, RLS returns nothing, and the
 * control would say off), then confirm the row - and if the row is missing while the
 * subscription is there, put it back instead of reporting off.
 */
type PushListener = (state: PushState) => void
const listeners = new Set<PushListener>()
let latest: PushState | null = null

/** The last answer any control got, so a second control renders it without asking again. */
export function pushStateSnapshot(): PushState | null {
  return latest
}

/** Both the bell and the card listen here: enabling from one lights up the other. */
export function onPushState(listener: PushListener): () => void {
  listeners.add(listener)
  if (latest) listener(latest)
  return () => { listeners.delete(listener) }
}

function publish(state: PushState): PushState {
  latest = state
  listeners.forEach((listener) => listener(state))
  return state
}

async function readPushState(): Promise<PushState> {
  if (!supported()) return needsHomeScreenInstall() ? 'ios-install' : 'unsupported'
  if (needsHomeScreenInstall()) return 'ios-install'
  if (Notification.permission === 'denied') return 'denied'
  // Not 'granted' means Chrome will drop every push on the floor, silently, while the
  // browser still hands out a subscription and the row still looks healthy. Clearing a
  // site's data puts it back to 'default', which is exactly how a phone ends up
  // registered and never ringing. Say off, so the bell asks again.
  if (Notification.permission !== 'granted') return 'off'
  if (!supabase) return 'off'

  let subscription: PushSubscription | null = null
  try {
    subscription = await currentSubscription()
  } catch {
    subscription = null
  }
  if (!subscription) return 'off'

  try {
    const { data } = await supabase.auth.getSession()
    const userId = data?.session?.user?.id
    // Signed out: the console is not the screen being looked at, and there is nothing
    // to confirm the row against. The browser side is on, so do not claim it is off.
    if (!userId) return 'subscribed'

    const { data: row, error } = await supabase
      .from('push_subscriptions')
      .select('id, dead_at')
      .eq('endpoint', subscription.endpoint)
      .maybeSingle()

    if (!error && row && !row.dead_at) {
      // Live. Say so, so the row's last_seen is the last time this device checked in.
      void supabase
        .from('push_subscriptions')
        .update({ last_seen: new Date().toISOString() })
        .eq('id', row.id)
        .then(() => undefined, () => undefined)
      return 'subscribed'
    }

    if (!error && row && row.dead_at) {
      // The push service refused this endpoint: the row is marked dead while this
      // browser still holds it. Saving it again would only fail again, so take a new
      // subscription from the browser and register that one.
      try {
        await rotateSubscription(userId, getActiveShopId())
        return 'subscribed'
      } catch {
        return 'off'
      }
    }

    // No row at all: the server has never heard of this endpoint, or it was pruned
    // before dead endpoints were kept. Either way the browser may be holding one the
    // push service has already dropped, so take a fresh subscription instead of
    // re-registering a maybe-dead one. If the browser will not rotate, save what it
    // has and let the next send say whether it is alive.
    try {
      await rotateSubscription(userId, getActiveShopId())
    } catch {
      await saveSubscription(subscription, getActiveShopId(), userId).catch(() => undefined)
    }
    return 'subscribed'
  } catch {
    return 'subscribed'
  }
}

/** The current answer, published so every control on the page agrees. */
export async function pushState(): Promise<PushState> {
  return publish(await readPushState())
}

/** Asks for permission, registers the worker, subscribes, and saves the row. */
async function enablePushNow(shopId: string): Promise<PushState> {
  if (!supported()) return needsHomeScreenInstall() ? 'ios-install' : 'unsupported'
  if (needsHomeScreenInstall()) return 'ios-install'
  if (!supabase) return 'unsupported'

  const permission = Notification.permission === 'granted' ? 'granted' : await requestPermission()
  if (permission === 'denied') return 'denied'
  // 'default' here means the question was never answered: either it was dismissed, or the
  // browser could not show it at all. Saying "off" would hide a device that needs a switch
  // turned on in Android's own settings, so it gets its own answer.
  if (permission !== 'granted') return 'prompt-blocked'

  const reg = await registration()
  const existing = await reg.pushManager.getSubscription()
  const subscription =
    existing ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) as unknown as BufferSource,
    }))

  await saveSubscription(subscription, shopId, await currentUserId())
  return 'subscribed'
}

export async function enablePush(shopId = getActiveShopId()): Promise<PushState> {
  return publish(await enablePushNow(shopId))
}

/** Unsubscribes this device and forgets its row. */
async function disablePushNow(): Promise<PushState> {
  if (!supported() || !supabase) return 'unsupported'
  const subscription = await currentSubscription().catch(() => null)
  if (!subscription) return 'off'
  const endpoint = subscription.endpoint
  await subscription.unsubscribe().catch(() => undefined)
  const userId = await currentUserId().catch(() => '')
  if (userId) await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', userId)
  return 'off'
}

export async function disablePush(): Promise<PushState> {
  return publish(await disablePushNow())
}

export const PUSH_MESSAGES_AR: Record<PushState, string> = {
  checking: 'بنتأكد من إعداد التنبيهات...',
  subscribed: 'تنبيهات الطلبات شغّالة على الجهاز ده.',
  off: 'تنبيهات الطلبات مقفولة على الجهاز ده.',
  denied: 'المتصفح مانع التنبيهات للموقع ده. لو سامسونج إنترنت: من المتصفح ← الإعدادات ← المواقع والتنزيلات ← الإشعارات، وخلي «إشعارات المواقع» مفتوحة وسماح الموقع ده مسموح. ولو لسه مقفولة، اتأكد من إعدادات الأندرويد نفسها: الإعدادات ← التطبيقات ← Samsung Internet ← الإشعارات، إنها مفتوحة. وبعدها فعّل من هنا.',
  'prompt-blocked': 'المتصفح مجابش سؤال السماح أصلاً، فالجهاز ده لسه مش مسموح له ينبّه. اتأكد من إعدادات الأندرويد: الإعدادات ← التطبيقات ← Samsung Internet ← الإشعارات (أو كروم لو بتستخدمه)، إنها مفتوحة، وبعدها ارجع واضغط تاني.',
  'ios-install': 'التنبيهات على الآيفون بتوصل بس لو الموقع مضاف للشاشة الرئيسية: من سفاري اضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية»، وافتحه من الأيقونة، وبعدها فعّل التنبيهات.',
  unsupported: 'الجهاز أو المتصفح ده مش بيدعم تنبيهات الويب. جرّب من كروم على الأندرويد أو من الآيفون بعد إضافته للشاشة الرئيسية.',
}
