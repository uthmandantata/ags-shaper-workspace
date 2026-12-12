import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** True once real values have been pasted into .env.local */
export const supabaseConfigured =
  !!url && !!anonKey && !url.startsWith('PASTE_') && !anonKey.startsWith('PASTE_')

/**
 * The app must only ever hold the anon (publishable) key. The service role (secret) key gets around every
 * row level security rule, including the secret ballot, so refuse to start if one was pasted in by mistake.
 */
function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload?.role === 'service_role'
  } catch {
    return false
  }
}

export const usingSecretKey = supabaseConfigured && isSecretKey(anonKey!)

if (!supabaseConfigured) {
  console.warn('Supabase is not configured yet. Add your project URL and anon key to .env.local, then restart the dev server.')
}
if (usingSecretKey) {
  console.error('VITE_SUPABASE_ANON_KEY holds the service role key. Replace it with the anon key: the app will not connect.')
}

// The anon key is safe in the browser: row level security in the database decides what each person can see.
// Never put the service role key in this app.
export const supabase = createClient(
  supabaseConfigured && !usingSecretKey ? url! : 'http://localhost:54321',
  supabaseConfigured && !usingSecretKey ? anonKey! : 'not-configured',
)
