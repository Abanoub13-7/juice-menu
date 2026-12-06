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
  if (existing) return existing
  return navigator.serviceWorker.register('/sw.js', { scope: '/' })
}

async function currentUserId(): Promise<string> {
  const { data } = await supabase!.auth.getUser()
  const id = data?.user?.id
  if (!id) throw new Error('no-session')
  return id
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return needsHomeScreenInstall() ? 'ios-install' : 'unsupported'
  if (needsHomeScreenInstall()) return 'ios-install'
  if (Notification.permission === 'denied') return 'denied'
  if (!supabase) return 'off'
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    const subscription = await reg?.pushManager.getSubscription()
    if (!subscription) return 'off'
    // A subscription that survived in the browser but not in the database is off too.
    const { data } = await supabase
      .from('push_subscriptions')
      .select('id')
      .eq('endpoint', subscription.endpoint)
      .maybeSingle()
    return data ? 'subscribed' : 'off'
  } catch {
    return 'off'
  }
}

/** Asks for permission, registers the worker, subscribes, and saves the row. */
export async function enablePush(shopId = getActiveShopId()): Promise<PushState> {
  if (!supported()) return needsHomeScreenInstall() ? 'ios-install' : 'unsupported'
  if (needsHomeScreenInstall()) return 'ios-install'
  if (!supabase) return 'unsupported'

  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'

  const reg = await registration()
  const existing = await reg.pushManager.getSubscription()
  const subscription =
    existing ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) as unknown as BufferSource,
    }))

  const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
  const endpoint = json.endpoint
  const p256dh = json.keys?.p256dh
  const auth = json.keys?.auth
  if (!endpoint || !p256dh || !auth) throw new Error('incomplete-subscription')

  const userId = await currentUserId()
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      endpoint,
      p256dh,
      auth,
      shop_id: shopId,
      user_id: userId,
      last_seen: new Date().toISOString(),
      user_agent: navigator.userAgent.slice(0, 120),
    },
    { onConflict: 'endpoint' },
  )
  if (error) throw new Error(error.message)
  return 'subscribed'
}

/** Unsubscribes this device and forgets its row. */
export async function disablePush(): Promise<PushState> {
  if (!supported() || !supabase) return 'unsupported'
  const reg = await navigator.serviceWorker.getRegistration('/')
  const subscription = await reg?.pushManager.getSubscription()
  if (!subscription) return 'off'
  const endpoint = subscription.endpoint
  await subscription.unsubscribe().catch(() => undefined)
  const userId = await currentUserId().catch(() => '')
  if (userId) await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', userId)
  return 'off'
}

export const PUSH_MESSAGES_AR: Record<PushState, string> = {
  checking: 'بنتأكد من إعداد التنبيهات...',
  subscribed: 'تنبيهات الطلبات شغّالة على الجهاز ده.',
  off: 'تنبيهات الطلبات مقفولة على الجهاز ده.',
  denied: 'المتصفح مانع التنبيهات للموقع ده. افتح إعدادات الموقع في المتصفح، وخلي «الإشعارات» مسموحة، وبعدها ارجع فعّلها من هنا.',
  'ios-install': 'التنبيهات على الآيفون بتوصل بس لو الموقع مضاف للشاشة الرئيسية: من سفاري اضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية»، وافتحه من الأيقونة، وبعدها فعّل التنبيهات.',
  unsupported: 'الجهاز أو المتصفح ده مش بيدعم تنبيهات الويب. جرّب من كروم على الأندرويد أو من الآيفون بعد إضافته للشاشة الرئيسية.',
}
