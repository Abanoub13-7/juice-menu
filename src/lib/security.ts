import { supabase } from './supabase'

/**
 * The platform's own security surface: the digest of what happened, the delivery
 * ceiling, the captcha keys, and two-step verification on an account.
 *
 * Everything here is either platform-owner only or the signed-in account's own
 * business; the database decides which, so a wrong caller gets a refusal rather
 * than an empty page that looks like good news.
 */

function client() {
  if (!supabase) throw new Error('no-supabase')
  return supabase
}

export interface SecurityAlert {
  id: string
  kind: string
  severity: 'info' | 'warning' | 'critical'
  shop_id: string | null
  title: string
  detail: string
  /** Which account it was about, when the alert is about one (a sign-in). */
  email: string | null
  /** The browser string as it arrived, so the panel can name the device and hide the rest. */
  user_agent: string | null
  created_at: string
  seen: boolean
}

export interface SecurityDigest {
  alerts: SecurityAlert[]
  unseen: number
}

export async function securityDigest(limit = 30): Promise<SecurityDigest> {
  const { data, error } = await client().rpc('platform_security_alerts', { p_limit: limit })
  if (error) throw error
  const digest = (data ?? {}) as Partial<SecurityDigest>
  return { alerts: digest.alerts ?? [], unseen: digest.unseen ?? 0 }
}

export async function markAlertsSeen(ids?: string[]): Promise<number> {
  const { data, error } = await client().rpc('platform_mark_alerts_seen', { p_ids: ids ?? null })
  if (error) throw error
  return Number(data ?? 0)
}

export interface DeliveryCap {
  per_hour: number
  last_hour: number
  per_shop: Record<string, number>
}

export async function deliveryCap(): Promise<DeliveryCap> {
  const { data, error } = await client().rpc('platform_delivery_cap')
  if (error) throw error
  const cap = (data ?? {}) as Partial<DeliveryCap>
  return { per_hour: Number(cap.per_hour ?? 20), last_hour: Number(cap.last_hour ?? 0), per_shop: cap.per_shop ?? {} }
}

export async function setDeliveryCap(perHour: number): Promise<DeliveryCap> {
  const { data, error } = await client().rpc('platform_set_delivery_cap', { p_per_hour: perHour })
  if (error) throw error
  const cap = (data ?? {}) as Partial<DeliveryCap>
  return { per_hour: Number(cap.per_hour ?? perHour), last_hour: Number(cap.last_hour ?? 0), per_shop: cap.per_shop ?? {} }
}

export interface CaptchaState {
  enabled: boolean
  site_key: string
  has_secret: boolean
  updated_at: string | null
}

export async function captchaState(): Promise<CaptchaState> {
  const { data, error } = await client().rpc('platform_captcha_state')
  if (error) throw error
  const state = (data ?? {}) as Partial<CaptchaState>
  return {
    enabled: Boolean(state.enabled),
    site_key: state.site_key ?? '',
    has_secret: Boolean(state.has_secret),
    updated_at: state.updated_at ?? null,
  }
}

/** The secret is written, never read back. Send '' to switch the captcha off. */
export async function setCaptcha(siteKey: string, secret: string): Promise<CaptchaState> {
  const { data, error } = await client().rpc('platform_set_captcha', { p_site_key: siteKey, p_secret: secret })
  if (error) throw error
  const state = (data ?? {}) as Partial<CaptchaState>
  return {
    enabled: Boolean(state.enabled),
    site_key: state.site_key ?? '',
    has_secret: Boolean(state.has_secret),
    updated_at: state.updated_at ?? null,
  }
}

/**
 * The auth provider keeps no per-attempt history in this database, so the page that
 * makes the attempt is the only place an attempt can be recorded. Best effort: a
 * script that talks to the provider directly stays invisible, and nothing here is
 * allowed to break a sign-in.
 */
export async function logSignIn(): Promise<void> {
  if (!supabase) return
  try {
    await supabase.rpc('log_sign_in')
  } catch {
    // never in the way of a login
  }
}

export async function logSignInFailed(email: string): Promise<void> {
  if (!supabase || !email) return
  try {
    await supabase.rpc('log_sign_in_failed', { p_email: email })
  } catch {
    // same
  }
}

/**
 * The database refuses the platform console to a session that has not passed its second
 * step. The guard raises this exact wording, and the console turns it into one sentence
 * with the way out, instead of a generic failure.
 */
export const TWO_STEP_REQUIRED = 'two_step_required'

export const TWO_STEP_NEEDED_AR =
  'لوحة المنصة بقت محتاجة التحقق بخطوتين. فعّل الخطوة التانية من صفحة الأمان، وبعدها ادخل تاني.'

export class TwoStepError extends Error {
  constructor() {
    super(TWO_STEP_NEEDED_AR)
    this.name = 'TwoStepError'
  }
}

/** Whether a failed call failed because the session has not passed its second step. */
export function isTwoStepRequired(error: unknown): boolean {
  if (error instanceof TwoStepError) return true
  if (!error || typeof error !== 'object') return false
  const message = (error as { message?: unknown }).message
  return typeof message === 'string' && message.includes(TWO_STEP_REQUIRED)
}

/**
 * The Turnstile site key for the login page, or '' when the platform has not set one.
 *
 * A site key is public by design; the secret stays in the table and is only used by the
 * auth service. An empty answer means the page shows no check and behaves exactly as
 * before, which is what keeps a project without captcha keys working.
 */
export async function loginCaptchaSiteKey(): Promise<string> {
  if (!supabase) return ''
  try {
    const { data, error } = await supabase.rpc('login_captcha_site_key')
    if (error) return ''
    return typeof data === 'string' ? data : ''
  } catch {
    return ''
  }
}

export interface MfaStatus {
  /** 'aal1' until the second step is done, 'aal2' after. */
  currentLevel: string | null
  nextLevel: string | null
  factorId: string | null
  factorName: string | null
}

export async function mfaStatus(): Promise<MfaStatus> {
  const c = client()
  const [{ data: level }, { data: factors }] = await Promise.all([
    c.auth.mfa.getAuthenticatorAssuranceLevel(),
    c.auth.mfa.listFactors(),
  ])
  const totp = (factors?.totp ?? []).find((f) => f.status === 'verified')
  return {
    currentLevel: level?.currentLevel ?? null,
    nextLevel: level?.nextLevel ?? null,
    factorId: totp?.id ?? null,
    factorName: totp?.friendly_name ?? null,
  }
}

/** True when the account has a second step and this session has not done it yet. */
export async function needsSecondStep(): Promise<boolean> {
  const status = await mfaStatus()
  return status.currentLevel === 'aal1' && status.nextLevel === 'aal2'
}

export async function verifySecondStep(code: string): Promise<void> {
  const c = client()
  const { factorId } = await mfaStatus()
  if (!factorId) throw new Error('no-factor')
  const { error } = await c.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s+/g, '') })
  if (error) throw error
}

export interface TotpEnrollment {
  factorId: string
  /** An SVG data URI the page can show as-is. */
  qr: string
  secret: string
}

export async function startTotpEnrollment(): Promise<TotpEnrollment> {
  const c = client()
  const { data, error } = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Juice Menu' })
  if (error) throw error
  const totp = (data as unknown as { id: string; totp: { qr_code: string; secret: string } })
  return { factorId: totp.id, qr: totp.totp.qr_code, secret: totp.totp.secret }
}

export async function confirmTotpEnrollment(factorId: string, code: string): Promise<void> {
  const c = client()
  const { data: challenge, error: challengeError } = await c.auth.mfa.challenge({ factorId })
  if (challengeError || !challenge) throw challengeError ?? new Error('no-challenge')
  const { error } = await c.auth.mfa.verify({ factorId, challengeId: challenge.id, code: code.replace(/\s+/g, '') })
  if (error) throw error
}

export async function disableTotp(factorId: string): Promise<void> {
  const { error } = await client().auth.mfa.unenroll({ factorId })
  if (error) throw error
}
