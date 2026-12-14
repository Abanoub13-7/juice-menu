import { supabase } from './supabase'
import { OrderError } from './orders'

/** The three roles a person can have inside one shop. */
export type ShopRole = 'owner' | 'admin' | 'barista'

export type MyShop = {
  shop_id: string
  name_ar: string
  name_en: string | null
  role: ShopRole
  is_active: boolean
}

export type StaffMember = {
  user_id: string
  email: string | null
  role: ShopRole
  member_since: string
}

export type CreateShopInput = {
  shop_id: string
  name_ar: string
  name_en?: string
  phone?: string
  address?: string
  copy_from?: string
  owner_email: string
}

export type CreateShopResult = {
  shop_id: string
  owner_email: string
  password: string
  password_notice?: string
  shop?: { categories?: number; products?: number; addons?: number }
}

function client() {
  if (!supabase) {
    throw new OrderError('قاعدة البيانات مش متوصّلة حاليًا', 'Supabase is not configured')
  }
  return supabase
}

/** The database speaks English; the screen speaks Egyptian Arabic. */
export function friendlyStaffError(error: unknown, fallback = 'حصلت مشكلة، حاول تاني'): string {
  const raw = error instanceof OrderError ? error.message : error instanceof Error ? error.message : String(error ?? '')
  const message = raw.toLowerCase()
  if (message.includes('authentication required')) return 'لازم تسجّل دخول الأول'
  if (message.includes('not allowed for this shop')) return 'الإجراء ده مش متاح لحسابك في المحل ده'
  if (message.includes('not allowed')) return 'الإجراء ده لصاحب المنصة بس'
  if (message.includes('at least one owner')) return 'لازم يفضل صاحب محل واحد على الأقل'
  if (message.includes('not a member of this shop')) return 'الشخص ده مش عضو في المحل ده'
  if (message.includes('no login with the email')) return 'مفيش حساب بالإيميل ده. اعمل الحساب الأول أو راجع الإيميل'
  if (message.includes('has not confirmed its email')) return 'الحساب ده لسه مأكدش إيميله، فمش هيعرف يسجّل دخول'
  if (message.includes('already exists')) return 'في محل بالاسم ده بالفعل'
  if (message.includes('role')) return 'الدور غير صحيح'
  if (message.includes('email')) return 'راجع الإيميل'
  if (error instanceof OrderError) return error.userMessage || fallback
  return fallback
}

function throwRpc(error: { message: string } | null, fallback?: string): never {
  throw new OrderError(error?.message ?? fallback ?? 'request failed', error?.message)
}

/**
 * One answer per question for as long as one person stays signed in.
 *
 * Every console page asks who you are: my_shops, am_i_platform_admin and the
 * shop's billing each cost a round trip to the database, and a tab switch used
 * to pay for the same three answers again. They cannot change under a signed-in
 * session, so the first answer is kept and every later page reads it.
 */
const sessionAnswers = new Map<string, Promise<unknown>>()

function answerOnce<T>(key: string, run: () => Promise<T>): Promise<T> {
  const kept = sessionAnswers.get(key)
  if (kept) return kept as Promise<T>
  const pending = run().catch((error) => {
    sessionAnswers.delete(key)
    throw error
  })
  sessionAnswers.set(key, pending)
  return pending
}

/** Drop the kept answers after a sign-out, or after who may do what changes. */
export function forgetSessionAnswers(): void {
  sessionAnswers.clear()
}

/** The shops this login belongs to, with its role in each. */
export function myShops(): Promise<MyShop[]> {
  return answerOnce('my_shops', async () => {
    const { data, error } = await client().rpc('my_shops')
    if (error) throwRpc(error)
    return (data ?? []) as MyShop[]
  })
}

/** The role of the signed-in login inside one shop, or null. */
export async function myRoleForShop(shopId: string): Promise<ShopRole | null> {
  try {
    const shops = await myShops()
    return shops.find((shop) => shop.shop_id === shopId)?.role ?? null
  } catch {
    return null
  }
}

export function amIPlatformAdmin(): Promise<boolean> {
  return answerOnce('platform_admin', async () => {
    const { data, error } = await client().rpc('am_i_platform_admin')
    if (error) return false
    return Boolean(data)
  })
}

export interface ShopAccess {
  /** The role this login holds inside the shop, or null when it holds none. */
  role: ShopRole | null
  /** True when the login is a platform admin, which manages every shop. */
  platformAdmin: boolean
  /** True when the login may use this shop's manager sections. */
  canManage: boolean
}

/**
 * The single answer to "what may this login do inside this shop". Every shop page
 * calls this instead of testing the role itself, so a platform admin is treated
 * the same everywhere and no page keeps its own older rule.
 */
export async function shopAccess(shopId: string): Promise<ShopAccess> {
  const [role, platformAdmin] = await Promise.all([
    myRoleForShop(shopId),
    amIPlatformAdmin().catch(() => false),
  ])
  return { role, platformAdmin, canManage: platformAdmin || role === 'owner' || role === 'admin' }
}

/**
 * The same answer, but never longer than a few seconds.
 *
 * Offline, the role cannot be asked for at all, and the request does not fail: the client
 * will not send a query until it has an access token, and with no network that token
 * acquisition keeps retrying in the background. The promise then never settles, and every
 * console screen that waits for it sits on «جارِ التحقق من الدخول...» for as long as the
 * retries last, which is exactly the moment the saved copy was meant to appear.
 *
 * A timeout here is not a refusal. It answers «no role for now», which is what an offline
 * phone knows, and every caller already has a saved copy for that answer. Nothing is signed
 * out: only the server saying the session is bad does that, and that is getBaristaSession's
 * job, not this one's.
 */
export async function shopAccessWithin(shopId: string, ms?: number): Promise<ShopAccess> {
  const empty: ShopAccess = { role: null, platformAdmin: false, canManage: false }
  // A phone that knows it has no connection does not need four seconds to say so. One that
  // thinks it is online (the shop's wifi dropped, the bars are there) gets long enough for a
  // slow answer and no longer: past that the copy is a better answer than a spinner.
  const budget = ms ?? (typeof navigator !== 'undefined' && navigator.onLine === false ? 300 : 2500)
  let timer: number | undefined
  const timeout = new Promise<ShopAccess>((resolve) => {
    timer = window.setTimeout(() => resolve(empty), budget)
  })
  try {
    return await Promise.race([shopAccess(shopId).catch(() => empty), timeout])
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}

/** The shop's own account: its owner's email. Readable by the shop's owner/admin and by
 *  a platform admin, without the second step the platform board needs. */
export async function shopOwnerEmail(shopId: string): Promise<string | null> {
  const { data, error } = await client().rpc('shop_owner_email', { p_shop_id: shopId })
  if (error) return null
  return typeof data === 'string' && data ? data : null
}

export async function staffList(shopId: string): Promise<StaffMember[]> {
  const { data, error } = await client().rpc('staff_list', { p_shop_id: shopId })
  if (error) throwRpc(error)
  return (data ?? []) as StaffMember[]
}

export async function staffSetRole(shopId: string, userId: string, role: ShopRole): Promise<void> {
  const { error } = await client().rpc('staff_set_role', { p_shop_id: shopId, p_user_id: userId, p_role: role })
  if (error) throwRpc(error)
  forgetSessionAnswers()
}

export async function staffRemove(shopId: string, userId: string): Promise<void> {
  const { error } = await client().rpc('staff_remove', { p_shop_id: shopId, p_user_id: userId })
  if (error) throwRpc(error)
  forgetSessionAnswers()
}

/**
 * Creates a shop, its owner login and a copy of another shop's menu.
 * Runs in the create-shop Edge Function, which holds the secret key; the
 * browser never sees it. The password comes back exactly once.
 */
export async function createShop(input: CreateShopInput): Promise<CreateShopResult> {
  const { data, error } = await client().functions.invoke('create-shop', { body: input })
  if (error) {
    // the function answers with JSON; read the message out of the body when we can
    let message = error.message
    try {
      const context = (error as { context?: { json?: () => Promise<{ message?: string }> } }).context
      const body = await context?.json?.()
      if (body?.message) message = body.message
    } catch {
      // keep the original message
    }
    throw new OrderError(message, message)
  }
  return data as CreateShopResult
}

/**
 * Proves the person at the keyboard knows the password in use before anything is
 * changed. The provider has no "confirm current password" of its own, so the page
 * signs in again with it: a wrong password fails here and changes nothing.
 */
export async function confirmCurrentPassword(current: string, captchaToken?: string | null): Promise<void> {
  const c = client()
  const { data } = await c.auth.getUser()
  const email = data.user?.email
  if (!email) throw new OrderError('مش قادرين نتأكد من الحساب، اعمل دخول تاني')
  // The provider's captcha protection covers this password sign-in too, so the page
  // sends the token with it. A refused check is not a wrong password and must not be
  // reported as one: the person would go hunting for a password that is right.
  const { error } = await c.auth.signInWithPassword({
    email,
    password: current,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  })
  if (error) {
    const code = (error as { code?: string }).code ?? ''
    const message = error.message.toLowerCase()
    if (code === 'captcha_failed' || message.includes('captcha')) {
      throw new OrderError('التحقق الأمني محتاج يتعمل تاني — علّم على المربع وجرّب من جديد.', error.message, 'captcha_failed')
    }
    throw new OrderError('كلمة المرور الحالية غلط', error.message)
  }
}

/** Sets the new password and ends every other session; this device stays signed in. */
export async function setMyPassword(password: string): Promise<void> {
  const c = client()
  const { error } = await c.auth.updateUser({ password })
  if (error) {
    const message = error.message.toLowerCase()
    if (message.includes('at least')) throw new OrderError('كلمة المرور لازم تكون 10 حروف على الأقل', error.message)
    if (message.includes('same')) throw new OrderError('كلمة المرور الجديدة لازم تختلف عن القديمة', error.message)
    throw new OrderError('تعذر تغيير كلمة المرور', error.message)
  }
  // Anyone else holding a session on this account is out. If the provider refuses,
  // the password still changed, so this is not worth failing the page over.
  try {
    await c.auth.signOut({ scope: 'others' })
  } catch {
    // keep going: the change itself succeeded
  }
}
