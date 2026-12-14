import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * True once VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set. The rest of
 * the app checks this before touching `supabase` so that running the menu
 * without a database configured (e.g. local preview) fails gracefully
 * instead of throwing on import.
 */
export const isSupabaseConfigured = Boolean(url && anonKey)

/** The client, for the calls below that have to refresh it. Set right after creation. */
let client: SupabaseClient | null = null

/** One refresh at a time, shared by every call that needs it.
 *
 *  A refresh token is single use: the server trades it for a new pair and the old one
 *  stops working. Six console reads that each notice an expired token and each ask for a
 *  refresh would spend the same token six times, and the ones that lose the race are
 *  refused - which used to leave the console holding a session the server no longer
 *  accepts, on a loading screen. One shared refresh answers all of them. */
let refreshing: Promise<string | null> | null = null

/** The calls that carry the session. The auth endpoints are not among them: a 401 there
 *  is the refresh's own answer, and retrying it would go round in a circle. */
const DATA_CALL = /\/(rest|functions|storage)\/v1\//

/** A refresh the server refused, as opposed to one that could not be made.
 *
 *  A phone in a lift fails with a fetch error and must keep its session - that is a bad
 *  connection, not a signed-out person. A refused token comes back as a 4xx answer and
 *  means this device really is outside. */
function isRefusal(error: unknown): boolean {
  if (!error) return false
  const status = (error as { status?: unknown }).status
  if (typeof status === 'number' && status >= 400 && status < 500) return true
  const message = String((error as { message?: unknown }).message ?? '')
  return /invalid refresh token|already used|refresh token not found|token is expired|invalid jwt/i.test(message)
}

/** Take this device out of the session and put it on the sign-in screen.
 *
 *  A dead session is not a page to stare at: it is a person who has to sign in again. The
 *  copies the console saved stay where they are - they belong to the login that made
 *  them, and the next sign-in by the same account finds them again. */
async function signOutAfterRefusal(): Promise<void> {
  try {
    await client?.auth.signOut({ scope: 'local' })
  } catch {
    /* already gone */
  }
  try {
    if (url) {
      const ref = new URL(url).hostname.split('.')[0]
      window.localStorage.removeItem(`sb-${ref}-auth-token`)
    }
  } catch {
    /* a browser that refuses storage still gets the redirect */
  }
  try {
    window.dispatchEvent(new Event('jm-session-expired'))
  } catch {
    /* no window to tell */
  }
}

/** Refresh the session once for everyone waiting, and answer with the new token. */
function refreshOnce(): Promise<string | null> {
  if (refreshing) return refreshing
  const run = (async (): Promise<string | null> => {
    if (!client) return null
    try {
      const { data, error } = await client.auth.refreshSession()
      if (data?.session?.access_token) return data.session.access_token
      if (isRefusal(error)) await signOutAfterRefusal()
      return null
    } catch {
      // A refresh that threw is either a dead connection or a token the server would not
      // take, and the two need opposite answers. The SDK knows which: if it still holds a
      // session, keep it and try again later; if it holds nothing, this device is out.
      const live = await client.auth.getSession().catch(() => null)
      if (!live?.data.session) await signOutAfterRefusal()
      return null
    }
  })()
  refreshing = run
  void run.finally(() => {
    if (refreshing === run) refreshing = null
  })
  return run
}

/**
 * Every data call goes through here.
 *
 * A session that has just gone past its hour answers 401 on the next read, and the read
 * simply failed: the screen kept a spinner and the person was left with a console that
 * looked frozen until he cleared the browser. One refresh, then the same call again with
 * the new token, is the whole fix. When the refresh is refused, the device is signed out
 * properly instead, so the next screen is the sign-in and not a dead one.
 */
/** How long a read may take before it counts as a network that is not there.
 *
 *  A dropped connection does not fail a request in the browser: the request sits there
 *  until the platform gives up, which on a phone can be minutes, and every screen waiting
 *  on it waits too. A read that has not answered by now is not going to answer usefully,
 *  and every console screen already has the copy this phone last read for exactly this
 *  case. Only reads are cut: a write is never abandoned mid-flight, because a write that
 *  failed after the server applied it is worse than one that is slow. */
const READ_DEADLINE_MS = 5000

function withReadDeadline(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = String(init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
  if (method !== 'GET' || !DATA_CALL.test(target)) return fetch(input, init)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), READ_DEADLINE_MS)
  let signal: AbortSignal = controller.signal
  const outer = init?.signal
  const anySignal = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any
  if (outer && typeof anySignal === 'function') {
    try { signal = anySignal([outer, controller.signal]) } catch { signal = controller.signal }
  }
  return fetch(input, { ...init, signal }).finally(() => clearTimeout(timer))
}

const retryingFetch: typeof fetch = async (input, init) => {
  const response = await withReadDeadline(input, init)
  if (response.status !== 401 || !client) return response
  const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!DATA_CALL.test(target)) return response
  // A stream body cannot be sent twice; a JSON string can, and that is what these calls send.
  const body = init?.body
  if (body && typeof body !== 'string') return response
  const token = await refreshOnce()
  if (!token) {
    // The server answered, and it answered 401: the connection is fine, so a refresh that
    // produced no token is a session this device no longer has. The SDK keeps the stale
    // session in memory after a failed refresh, so its own answer cannot decide this.
    // Signed out here means the next screen is the sign-in, not «check your connection».
    await signOutAfterRefusal()
    return response
  }
  const headers = new Headers(init?.headers ?? undefined)
  headers.set('Authorization', `Bearer ${token}`)
  return withReadDeadline(target, { ...init, headers })
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url as string, anonKey as string, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      global: { fetch: retryingFetch },
    })
  : null

client = supabase

/** Only the anon (public) key is ever read here — never a service-role key.
 *  See supabase/schema.sql for the RLS policies that make the anon key safe
 *  to ship to the browser. */

/** A provider activation is deliberately isolated from any saved staff session. */
export function createActivationClient() {
  if (!url || !anonKey) throw new Error('Supabase not configured')
  return createClient(url, anonKey, {
    auth: { storageKey: 'jm-staff-activation', persistSession: false, autoRefreshToken: false, detectSessionInUrl: true },
  })
}
