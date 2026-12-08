import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface AppConfig { supabaseUrl: string; supabaseAnonKey: string }

let client: SupabaseClient | null = null
let loaded: Promise<AppConfig | null> | null = null

/** Reads ./config.json (filled in per salon at install time). Returns null if not configured. */
export function loadConfig(): Promise<AppConfig | null> {
  if (!loaded) {
    loaded = fetch('./config.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((c: Partial<AppConfig> | null) => {
        if (!c || typeof c.supabaseUrl !== 'string' || typeof c.supabaseAnonKey !== 'string') return null
        const url = c.supabaseUrl.replace(/\/$/, '')
        // production: a Supabase project URL; local testing: the page's own origin on localhost
        const okUrl = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || (location.hostname === 'localhost' && url === location.origin)
        if (!okUrl || c.supabaseAnonKey.length < 20) return null
        return { supabaseUrl: url, supabaseAnonKey: c.supabaseAnonKey }
      })
      .catch(() => null)
  }
  return loaded
}

export async function getClient(): Promise<SupabaseClient | null> {
  if (client) return client
  const c = await loadConfig()
  if (!c) return null
  client = createClient(c.supabaseUrl, c.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  })
  return client
}

/** Known error codes raised by the database functions. */
export const ERROR_CODES = [
  'consent_required', 'bad_name', 'bad_phone', 'slot_taken', 'busy', 'too_many', 'closed', 'shop_only',
  'remote_full', 'already_in_queue', 'bad_service', 'bad_barber', 'forbidden', 'no_such_user', 'bad_pay',
  'bad_plan', 'sub_not_found', 'sub_expired', 'sub_service', 'sub_today', 'sub_limit', 'no_customer',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number] | 'network'

export function errorCode(e: unknown): ErrorCode {
  const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  return ERROR_CODES.find((c) => msg.includes(c)) ?? 'network'
}
