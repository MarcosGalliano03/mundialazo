// Cliente Drizzle sobre postgres-js, apuntando a la base de Supabase.
//
// Usamos la connection string de Supabase (DATABASE_URL). En serverless conviene
// el pooler de Supabase (puerto 6543, modo "transaction") para las queries de
// runtime; las migrations corren contra la conexión directa (puerto 5432).

import 'server-only';

import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import * as schema from './schema';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('Falta DATABASE_URL en el entorno.');
}

// prepare:false es requerido por el pooler de Supabase en modo transaction.
const client = postgres(connectionString, { prepare: false });

export const db = drizzle(client, { schema });

export * from './schema';
