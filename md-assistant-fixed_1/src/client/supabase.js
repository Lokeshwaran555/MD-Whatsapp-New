import { createClient } from '@supabase/supabase-js';

// These are injected at build time by Vite — defined in .env as VITE_* variables.
// The server uses SUPABASE_URL + SUPABASE_SERVICE_KEY (no VITE_ prefix).
// This client uses the anon key + RLS, which only exposes non-personal data.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn(
    '⚠️  VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY not set. ' +
    'Real-time dashboard features will be disabled. ' +
    'Add these to your .env file and rebuild.'
  );
}

export const supabase = (SUPABASE_URL && SUPABASE_ANON_KEY)
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
