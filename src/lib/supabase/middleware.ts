// Refresca la sesión de Supabase en cada request y garantiza que SIEMPRE haya
// un usuario: si no hay sesión, hace sign-in anónimo. Así las Server Actions
// y Server Components siempre tienen un userId (el de auth.users) sin pedir login.
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Escribir en la request (para este ciclo) y en la response (al browser).
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // IMPORTANTE: no metas lógica entre createServerClient y getUser().
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Sin sesión → usuario anónimo. signInAnonymously setea las cookies vía setAll.
  if (!user) {
    await supabase.auth.signInAnonymously();
  }

  return response;
}
