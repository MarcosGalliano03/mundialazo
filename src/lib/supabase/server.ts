// Cliente de Supabase para el servidor (Server Components, Route Handlers,
// Server Actions). Maneja la sesión vía cookies con @supabase/ssr.
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // setAll puede fallar si se llama desde un Server Component (no hay
            // response writable). Es seguro ignorarlo cuando hay middleware que
            // refresca la sesión.
          }
        },
      },
    },
  );
}
