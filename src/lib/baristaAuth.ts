import { supabase } from './supabase'
import { requestPersistentStorage } from './storagePersist'
import { OrderError } from './orders'
import type { Session } from '@supabase/supabase-js'
import { forgetSessionAnswers } from './staff'
import { forgetBillingAnswer } from './platform'
import { clearBoardSnapshots } from './boardSnapshot'
import { clearAdminSnapshots } from './adminCache'
import { clearAdminQueue } from './adminQueue'

function requireClient() {
  if (!supabase) {
    throw new OrderError('لوحة الباريستا غير مفعّلة حاليًا', 'Supabase is not configured')
  }
  return supabase
}

/**
 * Sign in with the password through our own sign-in function, which counts wrong
 * passwords against that one account and locks it for a while after five. The
 * browser could talk to the auth service directly, but then the limit would be a
 * suggestion: a script would skip it. The function does the grant itself, so the
 * count cannot be bypassed, and it answers with the wait when the account is locked.
 */
export async function signInBarista(email: string, password: string, captchaToken?: string | null): Promise<Session> {
  const client = requireClient()
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!base || !anon) throw new OrderError('لوحة الباريستا غير مفعّلة حاليًا', 'Supabase is not configured')

  let response: Response
  try {
    response = await fetch(`${base}/functions/v1/sign-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anon },
      body: JSON.stringify({ email, password, ...(captchaToken ? { captcha_token: captchaToken } : {}) }),
    })
  } catch (error) {
    throw new OrderError('تعذر الوصول للسيرفر، جرّب تاني', String(error))
  }

  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    error?: string
    retry_after?: number
    attempts_left?: number
  }

  // The auth service refused the captcha, not the password: say so, and never count it as
  // a wrong password.
  if (payload.error === 'captcha_failed') {
    throw new OrderError('التحقق الأمني محتاج يتعمل تاني — علّم على المربع وجرّب من جديد.', 'captcha_failed')
  }
  if (response.status === 429) {
    const wait = Math.max(1, Number(payload.retry_after ?? 60))
    const said = wait >= 120 ? `${Math.ceil(wait / 60)} دقايق` : wait > 60 ? 'دقيقتين' : `${wait} ثانية`
    throw new OrderError(`محاولات دخول كتير على الحساب ده. استنى ${said} وجرّب تاني.`, 'locked')
  }
  if (!response.ok || !payload.access_token || !payload.refresh_token) {
    const left = Number(payload.attempts_left)
    const tail = !Number.isFinite(left) || left <= 0
      ? ''
      : left === 1
        ? ' — فاضل محاولة واحدة'
        : left === 2
          ? ' — فاضل محاولتين'
          : ` — فاضل ${left} محاولات`
    throw new OrderError(`بيانات الدخول غير صحيحة${tail}`, payload.error ?? 'bad_credentials')
  }

  const { data, error } = await client.auth.setSession({
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
  })
  if (error || !data.session) {
    throw new OrderError('تعذر تسجيل الدخول', error?.message)
  }
  return data.session
}

/**
 * Signing out is a local act. The session is removed from this browser first, the
 * copies the console kept go with it, and only then is the server told - and nothing
 * waits for that answer. It used to `await client.auth.signOut()`, which is a network
 * call to revoke the token: on a bad connection the button simply hung and the person
 * was still signed in, which is exactly what he hit.
 */
export async function signOutBarista(): Promise<void> {
  // 1. the session leaves this browser now, even if the SDK is stuck
  try {
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
    if (url) {
      const ref = new URL(url).hostname.split('.')[0]
      window.localStorage.removeItem(`sb-${ref}-auth-token`)
    }
  } catch {
    // a browser that refuses storage still gets the rest of this
  }
  forgetSessionAnswers()
  forgetBillingAnswer()
  // The board's offline copy is this login's own orders: it goes with the session.
  clearBoardSnapshots()
  // So do the console's saved catalog, its review queue and the changes still
  // waiting to be sent: they belong to the login that made them, not to the phone.
  clearAdminSnapshots()
  clearAdminQueue()

  // 2. tell the server afterwards, without holding the way out for it
  try {
    const client = supabase
    if (client) void client.auth.signOut({ scope: 'local' }).catch(() => undefined)
  } catch {
    // nothing to do: the session is already gone from this browser
  }
}

/** The stored session as the browser has it, even if its token has just expired.
 *  Used only when a refresh could not be completed, so that a phone coming back from
 *  sleep on a bad connection is not signed out for it. */
function storedSession(): Session | null {
  try {
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
    if (!url) return null
    const ref = new URL(url).hostname.split('.')[0]
    const raw = window.localStorage.getItem(`sb-${ref}-auth-token`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { user?: { id?: string }; access_token?: string; refresh_token?: string }
    if (!parsed || !parsed.user) return null
    // Every path that finds a stored session teaches the phone which login it belongs to,
    // so the copies it saved can be found on the next first paint without a network call.
    if (parsed.user.id) {
      try { window.localStorage.setItem(LAST_USER_KEY, parsed.user.id) } catch { /* no storage */ }
    }
    return parsed as unknown as Session
  } catch {
    return null
  }
}

const wait = (ms: number) => new Promise((resolve) => { window.setTimeout(resolve, ms) })

/** A refresh the server refused, as opposed to one that could not be made. A phone in a
 *  lift fails with a fetch error and keeps its session; a refused token answers 4xx and
 *  means this device really is outside. */
function refusedRefresh(error: unknown): boolean {
  if (!error) return false
  const status = (error as { status?: unknown }).status
  if (typeof status === 'number' && status >= 400 && status < 500) return true
  const message = String((error as { message?: unknown }).message ?? '')
  return /invalid refresh token|already used|refresh token not found|token is expired|invalid jwt/i.test(message)
}

/** The session for this device.
 *
 * The person stays signed in until they sign out themselves: closing the app, coming
 * back after an idle stretch, or a worker update must not end the session. A refresh
 * that fails because the phone has no network yet is not a signed-out person, so it is
 * retried, then tried once more explicitly, and only then does it fall back to the
 * stored session so the page can stay open and try again on the next interaction.
 *
 * A refresh the server *refused* is the opposite case, and used to be handled the same
 * way: the stale session went back to the page, every read then answered 401, and the
 * console sat on a loading screen until someone cleared the browser. That answer is a
 * signed-out device, so it says so - after one more look at the storage, because another
 * tab may have refreshed the same session a moment earlier and this tab's token is only
 * the one that lost.
 */
export async function getBaristaSession(): Promise<Session | null> {
  // A read that never answers is not a signed-out device, and it must not hold the page
  // either: a dead network leaves supabase-js retrying its refresh in the background for
  // as long as it takes. The session this phone already stored is the answer, and the
  // next load asks again.
  let timer: number | undefined
  const deadline = new Promise<Session | null>((resolve) => {
    timer = window.setTimeout(() => resolve(storedSession()), 2500)
  })
  try {
    // A read that rejects is the same answer as one that never comes back: the session
    // this phone stored. Nothing on this path signs anyone out.
    return await Promise.race([resolveBaristaSession().catch(() => storedSession()), deadline])
  } catch {
    return storedSession()
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}

async function resolveBaristaSession(): Promise<Session | null> {
  if (!supabase) return null
  // With no connection there is nothing to refresh against, and asking anyway holds the
  // console on «جارِ التحقق من الدخول...» while the request times out: the session this
  // phone already stored is the answer.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const stored = storedSession()
    if (stored) return keepStorage(stored)
  }
  // A device that has never signed in has nothing to refresh. Asking anyway gets a
  // refusal ("refresh token not found"), and a refusal is the sign-out path: it sends
  // the person to the platform login and takes the shop's own sign-in form away with
  // it. No stored session is a signed-out device, not a refused one.
  if (!storedSession()) return null
  let lastError: unknown = null
  let refused = false
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await supabase.auth.getSession()
    if (data.session) return keepStorage(data.session)
    lastError = error
    if (attempt === 0) {
      // getSession() answers from memory. A refresh that failed leaves the stored
      // tokens in place, so asking for a refresh explicitly is worth one try.
      const refreshed = await supabase.auth.refreshSession().catch((e: unknown) => { lastError = e; return null })
      if (refreshed?.data.session) return keepStorage(refreshed.data.session)
      refused = refusedRefresh(refreshed?.error ?? lastError)
      if (refused) break
    }
    await wait(400 * (attempt + 1))
  }
  if (refused) {
    await wait(250)
    const again = await supabase.auth.getSession().catch(() => null)
    // Another tab may have refreshed this session a moment ago. Its token has to be one
    // that is still good: the refused token is sitting in memory, and handing that back
    // is the whole failure this branch exists to end.
    const fresh = again?.data.session
    const stillGood = Boolean(fresh?.expires_at && fresh.expires_at * 1000 > Date.now() + 5000)
    if (fresh && stillGood) return keepStorage(fresh)
    console.warn('session refused by the server: signing this device out')
    try { await supabase.auth.signOut({ scope: 'local' }) } catch { /* already gone */ }
    try {
      const raw = import.meta.env.VITE_SUPABASE_URL as string | undefined
      if (raw) window.localStorage.removeItem(`sb-${new URL(raw).hostname.split('.')[0]}-auth-token`)
    } catch { /* storage refused */ }
    // The screens send a null session to the sign-in; this is the same answer for a
    // screen that is already open, so the person lands on the form instead of a spinner.
    try { window.dispatchEvent(new Event('jm-session-expired')) } catch { /* no window */ }
    return null
  }
  if (lastError) console.warn('session refresh failed', lastError)
  return storedSession()
}

/** A signed-in session is the moment to ask the browser to keep this origin's storage:
 *  a phone that fills up otherwise evicts the session and the saved copies together. */
const LAST_USER_KEY = 'jm-last-user'

/** The login this phone was last signed in as.
 *
 *  Every saved copy is keyed by it, and the key is the only thing a first paint cannot get
 *  without asking the network. Remembering it is what lets the console open on the phone's
 *  own copy before any request is made; a real sign-out clears it. */
export function lastUserId(): string | null {
  try {
    return window.localStorage.getItem(LAST_USER_KEY) || null
  } catch {
    return null
  }
}

function keepStorage(session: Session): Session {
  void requestPersistentStorage()
  try {
    window.localStorage.setItem(LAST_USER_KEY, session.user.id)
  } catch {
    /* no storage: the copy is keyed by the id this visit already has */
  }
  return session
}

/** Frontend convenience check only; the database RPC remains the security boundary. */
export function isAdminSession(session: Session | null): boolean {
  return session?.user.app_metadata?.role === 'admin'
}

/** Fires whenever the barista's auth state changes (sign in/out, token refresh). */
export function onBaristaAuthChange(callback: (session: Session | null) => void) {
  if (!supabase) return () => {}
  const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(session))
  return () => data.subscription.unsubscribe()
}
