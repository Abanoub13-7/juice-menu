import { useEffect, useState } from 'react'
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
  lastAnswers.clear()
  // A role that was just changed must not be answered from the phone's memory either:
  // the next screen asks the server, and if it cannot, the saved copy is gone and the
  // screen says it is offline instead of showing rights the login may no longer have.
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith('jm-shop-access:')) window.localStorage.removeItem(key)
    }
  } catch {
    /* no storage, nothing kept */
  }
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
  /**
   * True only when the server answered this question. False means the question could not
   * be asked (no connection, a timeout, a dead DNS) and what is here is the last answer
   * this phone got, or nothing at all.
   *
   * The difference is the whole point: a transport failure is not a refusal. Only
   * `reachable` with `canManage` false is the server saying no, and only that may be shown
   * as a permission answer. Everything else is «offline».
   */
  reachable: boolean
}

/** The answer the last call reached for each shop, so a screen can tell an offline
 *  «no role» from a real one without threading a second value through every page. */
const lastAnswers = new Map<string, ShopAccess>()

/** The answer this phone last got for the shop, read synchronously, for a first paint.
 *  `reachable` is false: nothing was asked now, so a screen may use it to draw but may not
 *  present it as the live answer. */
export function savedShopAccess(shopId: string): ShopAccess | null {
  const saved = readSavedAccess(shopId)
  return saved ? accessFrom(shopId, saved, false) : null
}

/** The last answer this visit reached for the shop, or null when none was asked. */
export function lastShopAccess(shopId: string): ShopAccess | null {
  return lastAnswers.get(shopId) ?? null
}

/** True when this phone holds a real role in the shop, or that the login is a platform
 *  admin. An answer of «no role» is a real answer and is saved too, so the saved record
 *  alone does not make someone a member: the role has to be there. */
export function isSavedMember(shopId: string): boolean {
  const saved = readSavedAccess(shopId)
  return Boolean(saved && (saved.role !== null || saved.platformAdmin))
}

/**
 * Whether this login belongs to the shop, for the shell to decide what it may draw.
 *
 * `null` means nobody has answered yet, and until someone does the shell draws no shop
 * name: a shop's name and chrome belong to the people who work in it. A signed-in login
 * opening another shop's console address used to be shown that shop's name and its whole
 * header over «مفيش نت», which read as a network problem instead of the truth.
 *
 * A member offline keeps the header from the copy on the phone, which is the point of the
 * copy: the answer is only asked for when the phone does not already know.
 */
export function useShopMembership(shopId: string | null | undefined): boolean | null {
  const [member, setMember] = useState<boolean | null>(() => {
    if (!shopId) return null
    if (isSavedMember(shopId)) return true
    const live = lastAnswers.get(shopId)
    if (live?.reachable) return Boolean(live.role !== null || live.platformAdmin)
    return null
  })
  useEffect(() => {
    if (!shopId) {
      setMember(null)
      return
    }
    if (isSavedMember(shopId)) {
      setMember(true)
      return
    }
    let alive = true
    void shopAccessWithin(shopId).then((access) => {
      if (!alive) return
      setMember(Boolean(access.reachable && (access.role !== null || access.platformAdmin)))
    })
    return () => {
      alive = false
    }
  }, [shopId])
  return member
}

/** «May I manage this shop?» read off one answer, with the reachability kept separate. */
function accessFrom(shopId: string, answer: { role: ShopRole | null; platformAdmin: boolean }, reachable: boolean): ShopAccess {
  const canManage = answer.platformAdmin || answer.role === 'owner' || answer.role === 'admin'
  const access: ShopAccess = { role: answer.role, platformAdmin: answer.platformAdmin, canManage, reachable }
  lastAnswers.set(shopId, access)
  return access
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
/** A request that never reached the server, or came back before the server could answer. */
const TRANSPORT = /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|timed out|aborted|offline|enotfound|err_name_not_resolved|econnrefused|socket hang up|connection closed/

/**
 * Asked and refused, as against never asked.
 *
 * A database that says the session is not valid, or that this login may not read these
 * rows, has answered: the person really has no rights here, and the console must lock.
 * A request that never arrived says nothing about rights at all.
 */
function isRefusal(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase()
  if (!message) return false
  if (TRANSPORT.test(message)) return false
  return /authentication required|permission denied|not allowed|not a member|jwt|invalid claim|no api key|invalid api key|\b401\b|\b403\b/.test(message)
}

/** The signed-in login, read straight off the session this phone already keeps. */
function accessOwner(): string {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!/^sb-.*-auth-token$/.test(key)) continue
      const parsed = JSON.parse(window.localStorage.getItem(key) || 'null') as
        | { user?: { id?: unknown }; currentSession?: { user?: { id?: unknown } } }
        | null
      const id = parsed?.user?.id ?? parsed?.currentSession?.user?.id
      if (typeof id === 'string' && id) return id
    }
  } catch {
    /* no session to read: the answer is kept under the anonymous key */
  }
  return 'anon'
}

interface SavedAccess {
  role: ShopRole | null
  platformAdmin: boolean
  at: number
}

function savedAccessKey(shopId: string): string {
  return `jm-shop-access:${accessOwner()}:${shopId}`
}

function readSavedAccess(shopId: string): { role: ShopRole | null; platformAdmin: boolean } | null {
  try {
    const raw = window.localStorage.getItem(savedAccessKey(shopId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedAccess> | null
    if (!parsed || typeof parsed !== 'object') return null
    const role = parsed.role === 'owner' || parsed.role === 'admin' || parsed.role === 'barista' ? parsed.role : null
    return { role, platformAdmin: Boolean(parsed.platformAdmin) }
  } catch {
    return null
  }
}

function writeSavedAccess(shopId: string, answer: { role: ShopRole | null; platformAdmin: boolean }): void {
  try {
    const record: SavedAccess = { role: answer.role, platformAdmin: answer.platformAdmin, at: Date.now() }
    window.localStorage.setItem(savedAccessKey(shopId), JSON.stringify(record))
  } catch {
    /* no storage: the answer still holds for this visit, through lastAnswers */
  }
}

function forgetSavedAccess(shopId: string): void {
  try {
    window.localStorage.removeItem(savedAccessKey(shopId))
  } catch {
    /* nothing stored, nothing to drop */
  }
}

/** The question itself, asked so that failing to ask is not mistaken for «no». */
async function askShopAccess(shopId: string): Promise<{ role: ShopRole | null; platformAdmin: boolean }> {
  const shops = await myShops()
  const role = shops.find((shop) => shop.shop_id === shopId)?.role ?? null
  const { data, error } = await client().rpc('am_i_platform_admin')
  if (error) {
    if (isRefusal(error)) return { role, platformAdmin: false }
    throw error
  }
  return { role, platformAdmin: Boolean(data) }
}

export async function shopAccessWithin(shopId: string, ms?: number): Promise<ShopAccess> {
  // Whatever happens below, this function answers: a page waiting for it is a page that
  // draws nothing, and a spinner with no end is the failure this whole path exists to end.
  try {
    return await shopAccessWithinInner(shopId, ms)
  } catch {
    const fallback = readSavedAccess(shopId)
    return accessFrom(shopId, fallback ?? { role: null, platformAdmin: false }, false)
  }
}

async function shopAccessWithinInner(shopId: string, ms?: number): Promise<ShopAccess> {
  const saved = readSavedAccess(shopId)
  // A phone that knows it has no connection does not need four seconds to say so. One that
  // thinks it is online (the shop's wifi dropped, the bars are there) gets long enough for a
  // slow answer and no longer: past that the copy is a better answer than a spinner.
  const budget = ms ?? (typeof navigator !== 'undefined' && navigator.onLine === false ? 300 : 2500)
  let timer: number | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => resolve(null), budget)
  })
  try {
    const answer = await Promise.race([askShopAccess(shopId), timeout])
    if (answer) {
      // The server answered: this is the truth for now, and the copy follows it.
      writeSavedAccess(shopId, answer)
      return accessFrom(shopId, answer, true)
    }
  } catch (error) {
    if (isRefusal(error)) {
      // A real «no» from the server: the saved copy may not outlive it, or a person who
      // lost access would keep the console for as long as the phone remembers.
      forgetSavedAccess(shopId)
      return accessFrom(shopId, { role: null, platformAdmin: false }, true)
    }
    // Could not ask at all: fall through to the last answer this phone got.
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
  if (saved) return accessFrom(shopId, saved, false)
  return accessFrom(shopId, { role: null, platformAdmin: false }, false)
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
