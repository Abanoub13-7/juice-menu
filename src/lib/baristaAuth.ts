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

export async function signInBarista(email: string, password: string): Promise<Session> {
  const client = requireClient()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.session) {
    throw new OrderError('بيانات الدخول غير صحيحة', error?.message)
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
