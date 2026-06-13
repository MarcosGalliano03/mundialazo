// Seed de datos históricos: normaliza el scrape de 7a0 e importa a Postgres.
//
// Pipeline:
//   1. Lee ../7a0_tinnto/data/7a0-scrape.json (selección + mundial + jugadores)
//   2. Normaliza: posiciones 7a0 → GK/DEF/MID/FWD, país → ISO3 + confederación,
//      genera chemistry_tags [iso, year, confederation].
//   3. Deduplica: world_cups por año, teams por país, players por (nombre+país)
//      con desambiguación de apellidos repetidos en un mismo plantel.
//   4. Inserta en orden respetando FKs, idempotente (trunca lo histórico antes).
//
// Uso:  node --env-file=.env.local --import tsx scripts/seed.ts
//   o:  pnpm db:seed

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';

import * as schema from '../src/db/schema';
import type { Confederation } from './seed-maps';
import { COUNTRY_MAP, positionFromRaw } from './seed-maps';

// ──────────────────────────────────────────────────────────────────────────
// Tipos del JSON crudo
// ──────────────────────────────────────────────────────────────────────────

interface RawPlayer {
  number: string | null;
  name: string | null;
  position: string | null;
  rating: number;
}
interface RawSquad {
  seleccion: string;
  flag: string;
  mundial: string;
  players: RawPlayer[];
}

// ──────────────────────────────────────────────────────────────────────────
// Helpers de normalización
// ──────────────────────────────────────────────────────────────────────────

/** "Mundial 2018" → 2018 */
function parseYear(mundial: string): number {
  const m = mundial.match(/(\d{4})/);
  if (!m) throw new Error(`No pude parsear el año de: "${mundial}"`);
  return parseInt(m[1], 10);
}

function parseShirtNumber(raw: string | null): number | null {
  if (!raw) return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

// ──────────────────────────────────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────────────────────────────────

async function main() {
  const jsonPath = resolve(
    process.cwd(),
    '../7a0_tinnto/data/7a0-scrape.json',
  );
  const raw: RawSquad[] = JSON.parse(readFileSync(jsonPath, 'utf-8'));
  console.log(`📂 Leídas ${raw.length} combinaciones de ${jsonPath}\n`);

  // Acumuladores en memoria con UUIDs generados en el script (así podemos
  // armar todas las FKs antes de insertar).
  const worldCups = new Map<number, { id: string; year: number }>();
  const teams = new Map<
    string,
    {
      id: string;
      name: string;
      countryCode: string;
      flagUrl: string | null;
      confederation: Confederation;
    }
  >(); // key: countryCode
  const players = new Map<string, { id: string; name: string }>(); // key: name|countryCode[#n]
  const editions: (typeof schema.playerEditions.$inferInsert)[] = [];

  const warnings: string[] = [];

  for (const squad of raw) {
    const year = parseYear(squad.mundial);

    // world cup
    if (!worldCups.has(year)) {
      worldCups.set(year, { id: randomUUID(), year });
    }
    const wc = worldCups.get(year)!;

    // team (país)
    const country = COUNTRY_MAP[squad.seleccion];
    if (!country) {
      warnings.push(`País sin mapear (se saltea el plantel): "${squad.seleccion}"`);
      continue;
    }
    if (!teams.has(country.iso)) {
      teams.set(country.iso, {
        id: randomUUID(),
        name: squad.seleccion,
        countryCode: country.iso,
        flagUrl: squad.flag || null,
        confederation: country.confederation,
      });
    }
    const team = teams.get(country.iso)!;

    // Para desambiguar apellidos repetidos dentro de ESTE plantel/edición.
    const seenInSquad = new Set<string>();

    for (const rp of squad.players) {
      const name = (rp.name ?? '').trim();
      if (!name) continue;

      // Identidad del jugador: nombre + país. Si dos jugadores con el mismo
      // apellido están en el mismo plantel (ej. hermanos), el segundo recibe
      // un sufijo para no colisionar en el índice único (player, world_cup).
      let identity = `${name}|${country.iso}`;
      if (seenInSquad.has(identity)) {
        let n = 2;
        while (seenInSquad.has(`${identity}#${n}`)) n++;
        identity = `${identity}#${n}`;
        warnings.push(
          `Apellido repetido en ${squad.seleccion} ${squad.mundial}: "${name}" → identidad desambiguada`,
        );
      }
      seenInSquad.add(identity);

      if (!players.has(identity)) {
        players.set(identity, { id: randomUUID(), name });
      }
      const player = players.get(identity)!;

      const position = positionFromRaw(rp.position);
      if (!position) {
        warnings.push(
          `Posición sin mapear: "${rp.position}" (${name}, ${squad.seleccion}) → MID por defecto`,
        );
      }

      editions.push({
        id: randomUUID(),
        playerId: player.id,
        worldCupId: wc.id,
        teamId: team.id,
        position: position ?? 'MID',
        rawPosition: rp.position ?? null,
        rating: rp.rating,
        shirtNumber: parseShirtNumber(rp.number),
        chemistryTags: [country.iso, String(year), country.confederation],
      });
    }
  }

  // ── Resumen previo ──
  console.log('Normalización:');
  console.log(`  world_cups:      ${worldCups.size}`);
  console.log(`  teams:           ${teams.size}`);
  console.log(`  players:         ${players.size}`);
  console.log(`  player_editions: ${editions.length}`);
  if (warnings.length) {
    console.log(`\n⚠️  ${warnings.length} warnings:`);
    for (const w of [...new Set(warnings)]) console.log('   - ' + w);
  }

  // ── Conexión ──
  const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL_DIRECT / DATABASE_URL');
  const client = postgres(url, { prepare: false, max: 1 });
  const db = drizzle(client, { schema });

  try {
    console.log('\n🌱 Importando...');
    // Idempotente: limpiamos solo las tablas históricas (CASCADE por si hubiera
    // editions referenciadas; en seed no hay datos de runtime).
    await db.execute(
      sql`TRUNCATE TABLE ${schema.playerEditions}, ${schema.players}, ${schema.teams}, ${schema.worldCups} RESTART IDENTITY CASCADE`,
    );

    await db.insert(schema.worldCups).values([...worldCups.values()]);
    await db.insert(schema.teams).values([...teams.values()]);

    // players y editions en chunks (pueden ser miles de filas).
    const chunk = <T,>(arr: T[], size: number) =>
      Array.from({ length: Math.ceil(arr.length / size) }, (_, i) =>
        arr.slice(i * size, i * size + size),
      );

    for (const c of chunk([...players.values()], 500)) {
      await db.insert(schema.players).values(c);
    }
    for (const c of chunk(editions, 500)) {
      await db.insert(schema.playerEditions).values(c);
    }

    console.log('✅ Seed importado.');
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
