// Cliente de Supabase para el browser (Client Components).
// Se usa sobre todo para suscribirse a Realtime (cambios en las salas).
import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
