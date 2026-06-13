// Aplica las migrations de ./drizzle usando el migrador de drizzle-orm con
// la conexión postgres-js (prepare:false), que es la que conecta bien al
// pooler de Supabase. drizzle-kit migrate ocultaba el error real.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
if (!url) throw new Error('Falta DATABASE_URL_DIRECT / DATABASE_URL');

const sql = postgres(url, { prepare: false, max: 1 });
const db = drizzle(sql);

try {
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('✅ Migrations aplicadas.');
} catch (e) {
  console.error('❌ Error aplicando migrations:', e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
