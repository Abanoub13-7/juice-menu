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

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url as string, anonKey as string, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null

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
