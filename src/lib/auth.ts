import 'server-only';

import { createClient } from '@/lib/supabase/server';

/**
 * Devuelve el userId actual (anónimo o no). El middleware garantiza que siempre
 * haya sesión, así que en la práctica nunca debería ser null dentro de la app.
 */
export async function getUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** Igual que getUserId pero tira si no hay usuario (uso en mutaciones). */
export async function requireUserId(): Promise<string> {
  const id = await getUserId();
  if (!id) throw new Error('No hay sesión de usuario.');
  return id;
}
