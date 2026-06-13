import 'server-only';

import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/db';
import {
  type Position,
  playerEditions,
  players,
  roomPlayers,
  teams,
  userTeamSlots,
  userTeams,
  worldCups,
  type RoomConfig,
} from '@/db/schema';
import type {
  DraftState,
  PlacedSlot,
  RolledSquad,
  SquadEdition,
} from '@/lib/draft-types';
import { canFillSlot, playerTokens } from '@/lib/positions';
import { formationForSize, type Formation } from '@/lib/sim/formations';
import { randInt, rngFromString } from '@/lib/sim/rng';

export type { DraftState, PlacedSlot, RolledSquad, SquadEdition } from '@/lib/draft-types';

export interface EligibleSquad {
  teamId: string;
  worldCupId: string;
  teamName: string;
  year: number;
}

/** Pares (team, worldCup) del seed, opcionalmente filtrados por el pool del host. */
export async function listEligibleSquads(
  worldCupIds: string[] | undefined,
): Promise<EligibleSquad[]> {
  const rows = await db
    .select({
      teamId: playerEditions.teamId,
      worldCupId: playerEditions.worldCupId,
      teamName: teams.name,
      year: worldCups.year,
    })
    .from(playerEditions)
    .innerJoin(worldCups, eq(playerEditions.worldCupId, worldCups.id))
    .innerJoin(teams, eq(playerEditions.teamId, teams.id))
    .groupBy(playerEditions.teamId, playerEditions.worldCupId, teams.name, worldCups.year)
    .having(sql`count(*) >= 11`);
  return worldCupIds && worldCupIds.length > 0
    ? rows.filter((r) => worldCupIds.includes(r.worldCupId))
    : rows;
}

/** Las ~23 ediciones de una selección, con sus líneas elegibles. */
export async function getSquadEditions(
  teamId: string,
  worldCupId: string,
): Promise<SquadEdition[]> {
  const lineOrder = sql`case ${playerEditions.position}
    when 'GK' then 0 when 'DEF' then 1 when 'MID' then 2 else 3 end`;
  const rows = await db
    .select({
      id: playerEditions.id,
      name: players.name,
      position: playerEditions.position,
      rawPosition: playerEditions.rawPosition,
      rating: playerEditions.rating,
      shirtNumber: playerEditions.shirtNumber,
    })
    .from(playerEditions)
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .where(
      and(
        eq(playerEditions.teamId, teamId),
        eq(playerEditions.worldCupId, worldCupId),
      ),
    )
    .orderBy(lineOrder, sql`${playerEditions.rating} desc`);
  return rows.map((r) => ({
    ...r,
    tokens: playerTokens(r.rawPosition, r.position),
  }));
}

function squadOvr(editions: SquadEdition[]): number {
  const top = [...editions].sort((a, b) => b.rating - a.rating).slice(0, 11);
  if (!top.length) return 0;
  return Math.round(top.reduce((s, e) => s + e.rating, 0) / top.length);
}

async function buildRolled(teamId: string, worldCupId: string): Promise<RolledSquad> {
  const [meta] = await db
    .select({
      teamName: teams.name,
      countryCode: teams.countryCode,
      flagUrl: teams.flagUrl,
      confederation: teams.confederation,
      year: worldCups.year,
    })
    .from(teams)
    .innerJoin(worldCups, eq(worldCups.id, worldCupId))
    .where(eq(teams.id, teamId))
    .limit(1);
  const editions = await getSquadEditions(teamId, worldCupId);
  return {
    source: {
      teamId,
      worldCupId,
      teamName: meta.teamName,
      countryCode: meta.countryCode,
      flagUrl: meta.flagUrl,
      confederation: meta.confederation,
      year: meta.year,
      ovr: squadOvr(editions),
    },
    editions,
  };
}

interface PlacedRow extends PlacedSlot {
  sourceTeamId: string;
  sourceWorldCupId: string;
}

/** Jugadores colocados, con la selección fuente de cada uno (para exclusión). */
async function getPlacedSlots(userTeamId: string): Promise<PlacedRow[]> {
  return db
    .select({
      positionSlot: userTeamSlots.positionSlot,
      playerEditionId: userTeamSlots.playerEditionId,
      name: players.name,
      position: playerEditions.position,
      rating: playerEditions.rating,
      sourceCode: teams.countryCode,
      sourceYear: worldCups.year,
      sourceTeamId: playerEditions.teamId,
      sourceWorldCupId: playerEditions.worldCupId,
    })
    .from(userTeamSlots)
    .innerJoin(playerEditions, eq(userTeamSlots.playerEditionId, playerEditions.id))
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .innerJoin(teams, eq(playerEditions.teamId, teams.id))
    .innerJoin(worldCups, eq(playerEditions.worldCupId, worldCups.id))
    .where(eq(userTeamSlots.userTeamId, userTeamId));
}

function toPlaced(rows: PlacedRow[]): PlacedSlot[] {
  return rows.map((r) => ({
    positionSlot: r.positionSlot,
    playerEditionId: r.playerEditionId,
    name: r.name,
    position: r.position,
    rating: r.rating,
    sourceCode: r.sourceCode,
    sourceYear: r.sourceYear,
  }));
}

async function getOrCreateTeam(roomId: string, userId: string) {
  let [team] = await db
    .select()
    .from(userTeams)
    .where(and(eq(userTeams.roomId, roomId), eq(userTeams.userId, userId)))
    .limit(1);
  if (!team) {
    const [nick] = await db
      .select({ nickname: roomPlayers.nickname, teamName: roomPlayers.teamName })
      .from(roomPlayers)
      .where(and(eq(roomPlayers.roomId, roomId), eq(roomPlayers.userId, userId)))
      .limit(1);
    [team] = await db
      .insert(userTeams)
      .values({
        roomId,
        userId,
        formation: '4-3-3',
        displayName: nick?.teamName || nick?.nickname || 'Mi equipo',
      })
      .returning();
  }
  return team;
}

async function avgRatingOf(userTeamId: string): Promise<number> {
  const [r] = await db
    .select({ avg: sql<number>`coalesce(round(avg(${playerEditions.rating})), 0)::int` })
    .from(userTeamSlots)
    .innerJoin(playerEditions, eq(userTeamSlots.playerEditionId, playerEditions.id))
    .where(eq(userTeamSlots.userTeamId, userTeamId));
  return r?.avg ?? 0;
}

/**
 * Tira una selección. Si no hay tirada activa → tirada nueva (gratis, para el
 * próximo jugador). Si ya hay una activa → es un RE-TIRO y consume un retry del
 * presupuesto. Excluye las selecciones ya usadas (un jugador por selección).
 */
export async function rollForUser(opts: {
  roomId: string;
  userId: string;
  config: RoomConfig;
}): Promise<
  | { ok: true; roll: RolledSquad; retriesLeft: number }
  | { ok: false; error: string }
> {
  const { roomId, userId, config } = opts;
  const formation = formationForSize(config.teamSize);
  const team = await getOrCreateTeam(roomId, userId);
  const placed = await getPlacedSlots(team.id);
  if (placed.length >= formation.size)
    return { ok: false, error: 'Tu XI ya está completo.' };

  const used = new Set(
    placed.map((p) => `${p.sourceTeamId}:${p.sourceWorldCupId}`),
  );

  let retriesUsed = team.retriesUsed;
  const hasActiveRoll = !!team.sourceTeamId;
  let excludeCurrent: string | null = null;

  if (hasActiveRoll) {
    // RE-TIRO: cuesta un retry del presupuesto.
    const updated = await db
      .update(userTeams)
      .set({ retriesUsed: sql`${userTeams.retriesUsed} + 1` })
      .where(
        and(
          eq(userTeams.id, team.id),
          sql`${userTeams.retriesUsed} < ${config.retries}`,
        ),
      )
      .returning({ retriesUsed: userTeams.retriesUsed });
    if (updated.length === 0)
      return {
        ok: false,
        error: 'No te quedan re-tiros. Elegí un jugador de esta selección.',
      };
    retriesUsed = updated[0].retriesUsed;
    excludeCurrent = `${team.sourceTeamId}:${team.sourceWorldCupId}`;
  }

  const eligible = await listEligibleSquads(config.worldCupIds);
  const pool = eligible.filter(
    (s) =>
      !used.has(`${s.teamId}:${s.worldCupId}`) &&
      `${s.teamId}:${s.worldCupId}` !== excludeCurrent,
  );
  if (pool.length === 0)
    return { ok: false, error: 'No quedan selecciones para tirar.' };

  const rng = rngFromString(`${roomId}:${userId}:${placed.length}:${retriesUsed}`);
  const picked = pool[randInt(rng, pool.length)];
  await db
    .update(userTeams)
    .set({ sourceTeamId: picked.teamId, sourceWorldCupId: picked.worldCupId })
    .where(eq(userTeams.id, team.id));

  return {
    ok: true,
    roll: await buildRolled(picked.teamId, picked.worldCupId),
    retriesLeft: config.retries - retriesUsed,
  };
}

/** Elige UN jugador de la tirada activa y lo ubica en un slot de su línea. */
export async function pickPlayer(opts: {
  roomId: string;
  userId: string;
  config: RoomConfig;
  playerEditionId: string;
  positionSlot: string;
}): Promise<
  | { ok: true; placed: PlacedSlot[]; complete: boolean }
  | { ok: false; error: string }
> {
  const { roomId, userId, config, playerEditionId, positionSlot } = opts;
  const formation = formationForSize(config.teamSize);
  const team = await getOrCreateTeam(roomId, userId);
  if (!team.sourceTeamId || !team.sourceWorldCupId)
    return { ok: false, error: 'Tirá una selección primero.' };

  const slot = formation.slots.find((s) => s.id === positionSlot);
  if (!slot) return { ok: false, error: 'Slot inválido.' };

  const placed = await getPlacedSlots(team.id);
  if (placed.some((p) => p.positionSlot === positionSlot))
    return { ok: false, error: 'Ese puesto ya está ocupado.' };

  // El jugador tiene que ser de la selección tirada (anti-cheat).
  const [ed] = await db
    .select({
      name: players.name,
      position: playerEditions.position,
      rawPosition: playerEditions.rawPosition,
      teamId: playerEditions.teamId,
      worldCupId: playerEditions.worldCupId,
    })
    .from(playerEditions)
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .where(eq(playerEditions.id, playerEditionId))
    .limit(1);
  if (!ed || ed.teamId !== team.sourceTeamId || ed.worldCupId !== team.sourceWorldCupId)
    return { ok: false, error: 'Ese jugador no es de la selección actual.' };

  const tokens = playerTokens(ed.rawPosition, ed.position);
  if (!canFillSlot(tokens, slot.accepts))
    return { ok: false, error: `${ed.name} no juega de ${slot.label}.` };

  // Insertar y limpiar la tirada (hay que tirar de nuevo para el próximo).
  await db.transaction(async (tx) => {
    await tx.insert(userTeamSlots).values({
      userTeamId: team.id,
      positionSlot,
      playerEditionId,
    });
    await tx
      .update(userTeams)
      .set({ sourceTeamId: null, sourceWorldCupId: null })
      .where(eq(userTeams.id, team.id));
  });

  const newPlaced = await getPlacedSlots(team.id);
  return {
    ok: true,
    placed: toPlaced(newPlaced),
    complete: newPlaced.length === formation.size,
  };
}

/** Saca un jugador del XI (libera el puesto y su selección). */
export async function removeSlotForUser(opts: {
  roomId: string;
  userId: string;
  positionSlot: string;
}): Promise<{ ok: true; placed: PlacedSlot[] } | { ok: false; error: string }> {
  const { roomId, userId, positionSlot } = opts;
  const team = await getOrCreateTeam(roomId, userId);
  await db
    .delete(userTeamSlots)
    .where(
      and(
        eq(userTeamSlots.userTeamId, team.id),
        eq(userTeamSlots.positionSlot, positionSlot),
      ),
    );
  return { ok: true, placed: toPlaced(await getPlacedSlots(team.id)) };
}

/** Confirma el XI completo y marca al jugador como listo. */
export async function confirmXIForUser(opts: {
  roomId: string;
  userId: string;
  config: RoomConfig;
  teamName: string;
}): Promise<{ ok: true; teamRating: number } | { ok: false; error: string }> {
  const { roomId, userId, config, teamName } = opts;
  const formation = formationForSize(config.teamSize);
  const team = await getOrCreateTeam(roomId, userId);
  const placed = await getPlacedSlots(team.id);
  if (placed.length !== formation.size)
    return { ok: false, error: `Faltan ${formation.size - placed.length} jugadores.` };
  const teamRating = await avgRatingOf(team.id);
  await db.transaction(async (tx) => {
    await tx
      .update(userTeams)
      .set({
        formation: formation.name,
        teamRating,
        chemistryScore: 100,
        displayName: teamName || team.displayName || 'Mi equipo',
      })
      .where(eq(userTeams.id, team.id));
    await tx
      .update(roomPlayers)
      .set({ draftComplete: 1, teamName: teamName || null })
      .where(and(eq(roomPlayers.roomId, roomId), eq(roomPlayers.userId, userId)));
  });
  return { ok: true, teamRating };
}

/** Estado del draft del usuario (para hidratar la pantalla). */
export async function getDraftState(opts: {
  roomId: string;
  userId: string;
  config: RoomConfig;
}): Promise<DraftState> {
  const { roomId, userId, config } = opts;
  const formation = formationForSize(config.teamSize);
  const team = await getOrCreateTeam(roomId, userId);
  const placed = await getPlacedSlots(team.id);
  const roll =
    team.sourceTeamId && team.sourceWorldCupId
      ? await buildRolled(team.sourceTeamId, team.sourceWorldCupId)
      : null;
  return {
    roll,
    placed: toPlaced(placed),
    retriesLeft: config.retries - team.retriesUsed,
    formation: formation.name,
    complete: placed.length === formation.size,
    displayName: team.displayName,
  };
}
