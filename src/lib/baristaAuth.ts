import { supabase } from './supabase'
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
export async function signInBarista(email: string, password: string): Promise<Session> {
  const client = requireClient()
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!base || !anon) throw new OrderError('لوحة الباريستا غير مفعّلة حاليًا', 'Supabase is not configured')

  let response: Response
  try {
    response = await fetch(`${base}/functions/v1/sign-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anon },
      body: JSON.stringify({ email, password }),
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

export async function signOutBarista(): Promise<void> {
  const client = requireClient()
  await client.auth.signOut()
  forgetSessionAnswers()
  forgetBillingAnswer()
  // The board's offline copy is this login's own orders: it goes with the session.
  clearBoardSnapshots()
  // So do the console's saved catalog, its review queue and the changes still
  // waiting to be sent: they belong to the login that made them, not to the phone.
  clearAdminSnapshots()
  clearAdminQueue()
}

export async function getBaristaSession(): Promise<Session | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session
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
