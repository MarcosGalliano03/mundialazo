// Consulta del pool de player-editions (lo que se draftea), con filtros.
// Se usa desde el endpoint /api/players y desde Server Components del draft.

import { and, asc, count, desc, eq, gte, ilike, inArray, lte } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { db } from '@/db';
import {
  type Position,
  playerEditions,
  players,
  teams,
  worldCups,
} from '@/db/schema';

const POSITIONS = ['GK', 'DEF', 'MID', 'FWD'] as const;
const SORT_FIELDS = ['rating', 'name', 'year'] as const;

export type PlayerSort = (typeof SORT_FIELDS)[number];

export interface PlayerFilters {
  /** Años de mundial (ej. [2018, 2014]). */
  years?: number[];
  /** Códigos ISO de país (ej. ['BRA', 'ARG']). */
  countries?: string[];
  /** Líneas (GK/DEF/MID/FWD). */
  positions?: Position[];
  /** Confederaciones (UEFA, CONMEBOL, ...). */
  confederations?: string[];
  minRating?: number;
  maxRating?: number;
  /** Búsqueda por nombre (substring, case-insensitive). */
  q?: string;
  sort?: PlayerSort;
  order?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

/** Una entrada del pool: la player-edition enriquecida con jugador/equipo/mundial. */
export interface PoolEdition {
  id: string;
  rating: number;
  position: Position;
  shirtNumber: number | null;
  chemistryTags: string[];
  player: { id: string; name: string };
  team: {
    id: string;
    name: string;
    countryCode: string | null;
    confederation: string | null;
    flagUrl: string | null;
  };
  worldCup: { id: string; year: number };
}

export interface PlayerPage {
  data: PoolEdition[];
  pagination: { limit: number; offset: number; total: number };
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function buildWhere(f: PlayerFilters): SQL | undefined {
  const conds: SQL[] = [];

  if (f.years?.length) conds.push(inArray(worldCups.year, f.years));
  if (f.countries?.length) conds.push(inArray(teams.countryCode, f.countries));
  if (f.positions?.length) conds.push(inArray(playerEditions.position, f.positions));
  if (f.confederations?.length) {
    conds.push(
      inArray(
        teams.confederation,
        f.confederations as (typeof teams.confederation.enumValues)[number][],
      ),
    );
  }
  if (typeof f.minRating === 'number') conds.push(gte(playerEditions.rating, f.minRating));
  if (typeof f.maxRating === 'number') conds.push(lte(playerEditions.rating, f.maxRating));
  if (f.q) conds.push(ilike(players.name, `%${f.q}%`));

  return conds.length ? and(...conds) : undefined;
}

export async function getPlayerEditions(filters: PlayerFilters): Promise<PlayerPage> {
  const limit = Math.min(Math.max(filters.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const offset = Math.max(filters.offset ?? 0, 0);
  const where = buildWhere(filters);

  // Orden
  const dir = filters.order === 'asc' ? asc : desc;
  const sortCol =
    filters.sort === 'name'
      ? players.name
      : filters.sort === 'year'
        ? worldCups.year
        : playerEditions.rating;

  const rows = await db
    .select({
      id: playerEditions.id,
      rating: playerEditions.rating,
      position: playerEditions.position,
      shirtNumber: playerEditions.shirtNumber,
      chemistryTags: playerEditions.chemistryTags,
      playerId: players.id,
      playerName: players.name,
      teamId: teams.id,
      teamName: teams.name,
      countryCode: teams.countryCode,
      confederation: teams.confederation,
      flagUrl: teams.flagUrl,
      worldCupId: worldCups.id,
      year: worldCups.year,
    })
    .from(playerEditions)
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .innerJoin(teams, eq(playerEditions.teamId, teams.id))
    .innerJoin(worldCups, eq(playerEditions.worldCupId, worldCups.id))
    .where(where)
    // Desempate estable por id para paginación consistente.
    .orderBy(dir(sortCol), asc(playerEditions.id))
    .limit(limit)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: count() })
    .from(playerEditions)
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .innerJoin(teams, eq(playerEditions.teamId, teams.id))
    .innerJoin(worldCups, eq(playerEditions.worldCupId, worldCups.id))
    .where(where);

  const data: PoolEdition[] = rows.map((r) => ({
    id: r.id,
    rating: r.rating,
    position: r.position,
    shirtNumber: r.shirtNumber,
    chemistryTags: r.chemistryTags,
    player: { id: r.playerId, name: r.playerName },
    team: {
      id: r.teamId,
      name: r.teamName,
      countryCode: r.countryCode,
      confederation: r.confederation,
      flagUrl: r.flagUrl,
    },
    worldCup: { id: r.worldCupId, year: r.year },
  }));

  return { data, pagination: { limit, offset, total } };
}

// ──────────────────────────────────────────────────────────────────────────
// Parseo de query params → PlayerFilters
// ──────────────────────────────────────────────────────────────────────────

function csvInts(v: string | null): number[] | undefined {
  if (!v) return undefined;
  const nums = v
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n));
  return nums.length ? nums : undefined;
}

function csvStrings(v: string | null): string[] | undefined {
  if (!v) return undefined;
  const arr = v
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return arr.length ? arr : undefined;
}

function int(v: string | null): number | undefined {
  if (v == null || v === '') return undefined;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : undefined;
}

/** Construye PlayerFilters a partir de los searchParams de la request. */
export function parsePlayerFilters(sp: URLSearchParams): PlayerFilters {
  const positions = csvStrings(sp.get('position'))?.filter((p): p is Position =>
    (POSITIONS as readonly string[]).includes(p),
  );
  const sortRaw = sp.get('sort');
  const sort = (SORT_FIELDS as readonly string[]).includes(sortRaw ?? '')
    ? (sortRaw as PlayerSort)
    : undefined;

  return {
    // acepta ?year= y ?worldCup= como alias
    years: csvInts(sp.get('year') ?? sp.get('worldCup')),
    countries: csvStrings(sp.get('country') ?? sp.get('team')),
    positions,
    confederations: csvStrings(sp.get('confederation')),
    minRating: int(sp.get('minRating')),
    maxRating: int(sp.get('maxRating')),
    q: sp.get('q')?.trim() || undefined,
    sort,
    order: sp.get('order') === 'asc' ? 'asc' : undefined,
    limit: int(sp.get('limit')),
    offset: int(sp.get('offset')),
  };
}
