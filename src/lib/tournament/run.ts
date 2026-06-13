import 'server-only';

import { randomUUID } from 'node:crypto';

import { and, eq, inArray } from 'drizzle-orm';

import { db } from '@/db';
import {
  bracketSlots,
  groupSlots,
  matches,
  playerEditions,
  players,
  rooms,
  tournamentGroups,
  userTeamSlots,
  userTeams,
  type MatchStats,
  type Position,
  type RoomConfig,
  type TournamentAwards,
} from '@/db/schema';
import { listEligibleSquads } from '@/lib/draft';
import { simulateMatch } from '@/lib/sim/engine';
import { formationForSize, type Formation } from '@/lib/sim/formations';
import { randInt, rngFromString, shuffle } from '@/lib/sim/rng';
import type { SimPlayer, SimResult, SimTeam } from '@/lib/sim/types';

const GROUP_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;
const LINES: Position[] = ['GK', 'DEF', 'MID', 'FWD'];

// Cruces clásicos de octavos: [grupo ganador, grupo runner-up].
const R16_PAIRINGS: [number, number][] = [
  [0, 1], // 1A - 2B
  [2, 3], // 1C - 2D
  [4, 5], // 1E - 2F
  [6, 7], // 1G - 2H
  [1, 0], // 1B - 2A
  [3, 2], // 1D - 2C
  [5, 4], // 1F - 2E
  [7, 6], // 1H - 2G
];

interface MemTeam extends SimTeam {
  teamRating: number;
  isBot: boolean;
  /** Para los bots: filas a insertar. */
  botInsert?: {
    sourceTeamId: string;
    sourceWorldCupId: string;
    slots: { positionSlot: string; playerEditionId: string }[];
  };
}

interface MemMatch {
  id: string;
  round: 'group' | 'R16' | 'QF' | 'SF' | 'final';
  groupId: string | null;
  bracketSlotId: string | null;
  matchOrder: number;
  teamAId: string;
  teamBId: string;
  result: SimResult;
}

/** Carga el XI de un equipo real como SimTeam. */
async function loadRealSimTeam(
  team: typeof userTeams.$inferSelect,
): Promise<MemTeam | null> {
  const rows = await db
    .select({
      id: playerEditions.id,
      name: players.name,
      position: playerEditions.position,
      rating: playerEditions.rating,
    })
    .from(userTeamSlots)
    .innerJoin(playerEditions, eq(userTeamSlots.playerEditionId, playerEditions.id))
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .where(eq(userTeamSlots.userTeamId, team.id));
  if (rows.length === 0) return null;
  return {
    id: team.id,
    name: team.displayName || 'Equipo',
    chemistry: team.chemistryScore,
    teamRating: team.teamRating,
    isBot: false,
    xi: rows,
  };
}

/** Arma el mejor XI de una selección (top por línea) para los bots. */
function bestXI(
  editions: { id: string; name: string; position: Position; rating: number }[],
  formation: Formation,
): { xi: SimPlayer[]; slots: { positionSlot: string; playerEditionId: string }[] } {
  const byLine: Record<Position, typeof editions> = {
    GK: [],
    DEF: [],
    MID: [],
    FWD: [],
  };
  for (const e of editions) byLine[e.position].push(e);
  for (const l of LINES) byLine[l].sort((a, b) => b.rating - a.rating);

  const xi: SimPlayer[] = [];
  const slots: { positionSlot: string; playerEditionId: string }[] = [];
  const cursor: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const slot of formation.slots) {
    const ed = byLine[slot.line][cursor[slot.line]++];
    if (!ed) continue;
    xi.push({ id: ed.id, name: ed.name, position: ed.position, rating: ed.rating });
    slots.push({ positionSlot: slot.id, playerEditionId: ed.id });
  }
  return { xi, slots };
}

function avgRating(xi: SimPlayer[]): number {
  if (!xi.length) return 0;
  return Math.round(xi.reduce((s, p) => s + p.rating, 0) / xi.length);
}

type EdLite = { id: string; name: string; position: Position; rating: number };

/** Carga TODAS las ediciones de las selecciones pedidas en una sola query y las
 *  agrupa por `teamId:worldCupId` (evita 1 query por bot). */
async function loadSquadsBatch(
  pairs: { teamId: string; worldCupId: string }[],
): Promise<Map<string, EdLite[]>> {
  const teamIds = [...new Set(pairs.map((p) => p.teamId))];
  const wcIds = [...new Set(pairs.map((p) => p.worldCupId))];
  const rows = await db
    .select({
      teamId: playerEditions.teamId,
      worldCupId: playerEditions.worldCupId,
      id: playerEditions.id,
      name: players.name,
      position: playerEditions.position,
      rating: playerEditions.rating,
    })
    .from(playerEditions)
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .where(
      and(
        inArray(playerEditions.teamId, teamIds),
        inArray(playerEditions.worldCupId, wcIds),
      ),
    );
  const map = new Map<string, EdLite[]>();
  const want = new Set(pairs.map((p) => `${p.teamId}:${p.worldCupId}`));
  for (const r of rows) {
    const key = `${r.teamId}:${r.worldCupId}`;
    if (!want.has(key)) continue; // el producto cartesiano teamIds×wcIds trae de más
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push({ id: r.id, name: r.name, position: r.position, rating: r.rating });
  }
  return map;
}

/** Round-robin de 4: índices de los 6 cruces. */
const RR4: [number, number][] = [
  [0, 1],
  [2, 3],
  [0, 2],
  [1, 3],
  [0, 3],
  [1, 2],
];

interface Standing {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
  rank: number;
}

export interface TournamentRunResult {
  groupCount: number;
  matchCount: number;
  teamCount: number;
}

/**
 * Simula el torneo completo (32 equipos: reales + bots) y persiste todo en una
 * transacción. Determinístico por tournamentSeed.
 */
export async function runTournament(opts: {
  roomId: string;
  config: RoomConfig;
  tournamentSeed: string;
}): Promise<{ ok: true; data: TournamentRunResult } | { ok: false; error: string }> {
  const { roomId, config, tournamentSeed } = opts;
  const formation = formationForSize(config.teamSize);
  const size = config.tournamentSize || 32;
  const rng = rngFromString(tournamentSeed);

  // 1. Equipos reales (con draft completo).
  const realRows = await db
    .select()
    .from(userTeams)
    .where(and(eq(userTeams.roomId, roomId), eq(userTeams.isBot, 0)));
  const realTeams: MemTeam[] = [];
  const usedSquads = new Set<string>();
  for (const r of realRows) {
    const st = await loadRealSimTeam(r);
    if (st) {
      realTeams.push(st);
      if (r.sourceTeamId && r.sourceWorldCupId)
        usedSquads.add(`${r.sourceTeamId}:${r.sourceWorldCupId}`);
    }
  }
  if (realTeams.length === 0)
    return { ok: false, error: 'No hay ningún equipo armado todavía.' };
  if (realTeams.length > size)
    return { ok: false, error: `Hay más de ${size} equipos.` };

  // 2. Bots para rellenar.
  const need = size - realTeams.length;
  const eligible = (await listEligibleSquads(config.worldCupIds))
    .filter((s) => !usedSquads.has(`${s.teamId}:${s.worldCupId}`));
  if (eligible.length < need)
    return { ok: false, error: 'No hay suficientes selecciones para rellenar el torneo.' };

  const botSquads = shuffle(rng, eligible).slice(0, need);
  const squadMap = await loadSquadsBatch(
    botSquads.map((s) => ({ teamId: s.teamId, worldCupId: s.worldCupId })),
  );
  const botTeams: MemTeam[] = [];
  for (const sq of botSquads) {
    const eds = squadMap.get(`${sq.teamId}:${sq.worldCupId}`) ?? [];
    const { xi, slots } = bestXI(eds, formation);
    botTeams.push({
      id: randomUUID(),
      name: `${sq.teamName} ${sq.year}`,
      chemistry: 100,
      teamRating: avgRating(xi),
      isBot: true,
      xi,
      botInsert: { sourceTeamId: sq.teamId, sourceWorldCupId: sq.worldCupId, slots },
    });
  }

  const allTeams = [...realTeams, ...botTeams];
  const teamById = new Map(allTeams.map((t) => [t.id, t]));

  // 3. Sorteo por bombos de rating (4 bombos de 8 → uno por grupo).
  const groupCount = size / 4;
  const sorted = [...allTeams].sort((a, b) => b.teamRating - a.teamRating);
  const pots: MemTeam[][] = [];
  for (let p = 0; p < 4; p++) pots.push(shuffle(rng, sorted.slice(p * groupCount, (p + 1) * groupCount)));
  // groups[g] = [pot0, pot1, pot2, pot3]
  const groups: MemTeam[][] = Array.from({ length: groupCount }, () => []);
  for (let p = 0; p < 4; p++)
    for (let g = 0; g < groupCount; g++) groups[g].push(pots[p][g]);

  const groupIds = groups.map(() => randomUUID());
  const memMatches: MemMatch[] = [];
  let order = 0;

  // 4. Fase de grupos + standings.
  const standingsByGroup: Standing[][] = [];
  for (let g = 0; g < groupCount; g++) {
    const teams = groups[g];
    const st: Record<string, Standing> = {};
    for (const t of teams)
      st[t.id] = {
        teamId: t.id,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        points: 0,
        rank: 0,
      };

    for (const [i, j] of RR4) {
      const a = teams[i];
      const b = teams[j];
      const result = simulateMatch({
        seed: `${tournamentSeed}:${order}`,
        teamA: a,
        teamB: b,
        allowDraw: true,
      });
      memMatches.push({
        id: randomUUID(),
        round: 'group',
        groupId: groupIds[g],
        bracketSlotId: null,
        matchOrder: order++,
        teamAId: a.id,
        teamBId: b.id,
        result,
      });
      // standings
      st[a.id].played++; st[b.id].played++;
      st[a.id].gf += result.scoreA; st[a.id].ga += result.scoreB;
      st[b.id].gf += result.scoreB; st[b.id].ga += result.scoreA;
      if (result.scoreA > result.scoreB) {
        st[a.id].won++; st[a.id].points += 3; st[b.id].lost++;
      } else if (result.scoreB > result.scoreA) {
        st[b.id].won++; st[b.id].points += 3; st[a.id].lost++;
      } else {
        st[a.id].drawn++; st[b.id].drawn++; st[a.id].points++; st[b.id].points++;
      }
    }

    const table = Object.values(st).sort((x, y) => {
      if (y.points !== x.points) return y.points - x.points;
      const xgd = x.gf - x.ga, ygd = y.gf - y.ga;
      if (ygd !== xgd) return ygd - xgd;
      if (y.gf !== x.gf) return y.gf - x.gf;
      return rng() - 0.5; // moneda determinística
    });
    table.forEach((s, idx) => (s.rank = idx + 1));
    standingsByGroup.push(table);
  }

  // 5. Bracket: crear 15 slots y cablear el árbol.
  type BSlot = {
    id: string;
    round: 'R16' | 'QF' | 'SF' | 'final';
    slotIndex: number;
    teamAId: string | null;
    teamBId: string | null;
    nextSlotId: string | null;
    nextSlotSide: 'a' | 'b' | null;
    matchId: string | null;
    winnerTeamId: string | null;
  };
  const mk = (round: BSlot['round'], n: number): BSlot[] =>
    Array.from({ length: n }, (_, i) => ({
      id: randomUUID(),
      round,
      slotIndex: i,
      teamAId: null,
      teamBId: null,
      nextSlotId: null,
      nextSlotSide: null,
      matchId: null,
      winnerTeamId: null,
    }));
  const r16 = mk('R16', 8);
  const qf = mk('QF', 4);
  const sf = mk('SF', 2);
  const fin = mk('final', 1);
  r16.forEach((s, i) => {
    s.nextSlotId = qf[Math.floor(i / 2)].id;
    s.nextSlotSide = i % 2 === 0 ? 'a' : 'b';
  });
  qf.forEach((s, i) => {
    s.nextSlotId = sf[Math.floor(i / 2)].id;
    s.nextSlotSide = i % 2 === 0 ? 'a' : 'b';
  });
  sf.forEach((s, i) => {
    s.nextSlotId = fin[0].id;
    s.nextSlotSide = i % 2 === 0 ? 'a' : 'b';
  });

  // Llenar R16 desde los grupos (ganador 1X vs runner-up 2Y).
  r16.forEach((slot, i) => {
    const [wg, rg] = R16_PAIRINGS[i];
    slot.teamAId = standingsByGroup[wg][0].teamId;
    slot.teamBId = standingsByGroup[rg][1].teamId;
  });

  const allBSlots = [...r16, ...qf, ...sf, ...fin];
  const bSlotById = new Map(allBSlots.map((s) => [s.id, s]));

  // Simular ronda por ronda, propagando ganadores.
  function eliminationOf(teamId: string, round: string) {
    if (!eliminated.has(teamId)) eliminated.set(teamId, round);
  }
  const eliminated = new Map<string, string>();

  for (const round of [r16, qf, sf, fin]) {
    for (const slot of round) {
      if (!slot.teamAId || !slot.teamBId) continue;
      const a = teamById.get(slot.teamAId)!;
      const b = teamById.get(slot.teamBId)!;
      const result = simulateMatch({
        seed: `${tournamentSeed}:${order}`,
        teamA: a,
        teamB: b,
        allowDraw: false,
      });
      const matchId = randomUUID();
      memMatches.push({
        id: matchId,
        round: slot.round,
        groupId: null,
        bracketSlotId: slot.id,
        matchOrder: order++,
        teamAId: a.id,
        teamBId: b.id,
        result,
      });
      slot.matchId = matchId;
      const winnerId = result.winner === 'a' ? a.id : b.id;
      const loserId = result.winner === 'a' ? b.id : a.id;
      slot.winnerTeamId = winnerId;
      eliminationOf(loserId, slot.round);
      // Propagar.
      if (slot.nextSlotId) {
        const next = bSlotById.get(slot.nextSlotId)!;
        if (slot.nextSlotSide === 'a') next.teamAId = winnerId;
        else next.teamBId = winnerId;
      }
    }
  }

  const championId = fin[0].winnerTeamId!;
  const runnerUpId =
    fin[0].teamAId === championId ? fin[0].teamBId! : fin[0].teamAId!;

  // 6. Premios (de todos los eventos).
  const goals: Record<string, number> = {};
  const assists: Record<string, number> = {};
  const playerTeam: Record<string, string> = {};
  let totalGoals = 0;
  let momento: TournamentAwards['momentoDelTorneo'] = null;

  const playerToTeam = new Map<string, string>();
  for (const t of allTeams) for (const p of t.xi) playerToTeam.set(p.id, t.id);

  for (const m of memMatches) {
    for (const ev of m.result.events) {
      if (ev.type === 'goal' && ev.playerId) {
        goals[ev.playerId] = (goals[ev.playerId] ?? 0) + 1;
        playerTeam[ev.playerId] = playerToTeam.get(ev.playerId) ?? '';
        totalGoals++;
        // Momento: gol decisivo tardío en eliminatorias.
        if (m.round !== 'group' && ev.minute >= 80) {
          momento = {
            matchId: m.id,
            minute: ev.minute,
            playerId: ev.playerId,
            teamId: playerToTeam.get(ev.playerId) ?? '',
            note: ev.note ?? '',
          };
        }
      }
      if (ev.type === 'assist' && ev.playerId) {
        assists[ev.playerId] = (assists[ev.playerId] ?? 0) + 1;
        playerTeam[ev.playerId] = playerToTeam.get(ev.playerId) ?? '';
      }
    }
  }

  let mvpId = '';
  let mvpScore = -1;
  let botinId = '';
  let botinGoals = -1;
  for (const pid of new Set([...Object.keys(goals), ...Object.keys(assists)])) {
    const g = goals[pid] ?? 0;
    const a = assists[pid] ?? 0;
    if (g * 2 + a > mvpScore) {
      mvpScore = g * 2 + a;
      mvpId = pid;
    }
    if (g > botinGoals) {
      botinGoals = g;
      botinId = pid;
    }
  }

  // Equipo decepción: mayor teamRating eliminado temprano (grupos o R16).
  let decepcion: TournamentAwards['equipoDecepcion'] = null;
  for (const t of allTeams) {
    const reachedKnockout = r16.some(
      (s) => s.teamAId === t.id || s.teamBId === t.id,
    );
    const outRound = !reachedKnockout ? 'group' : eliminated.get(t.id);
    if (outRound === 'group' || outRound === 'R16') {
      if (!decepcion || t.teamRating > decepcion.teamRating) {
        decepcion = { teamId: t.id, teamRating: t.teamRating, round: outRound };
      }
    }
  }

  const awards: TournamentAwards = {
    championTeamId: championId,
    runnerUpTeamId: runnerUpId,
    mvp: {
      playerId: mvpId,
      teamId: playerTeam[mvpId] ?? '',
      goals: goals[mvpId] ?? 0,
      assists: assists[mvpId] ?? 0,
    },
    botinDeOro: {
      playerId: botinId,
      teamId: playerTeam[botinId] ?? '',
      goals: botinGoals,
    },
    momentoDelTorneo: momento,
    equipoDecepcion: decepcion,
    totals: { matchesPlayed: memMatches.length, totalGoals },
  };

  // 7. Persistir todo en una transacción.
  await db.transaction(async (tx) => {
    // Bots: userTeams + slots.
    if (botTeams.length) {
      await tx.insert(userTeams).values(
        botTeams.map((b) => ({
          id: b.id,
          roomId,
          userId: null,
          displayName: b.name,
          isBot: 1,
          sourceTeamId: b.botInsert!.sourceTeamId,
          sourceWorldCupId: b.botInsert!.sourceWorldCupId,
          formation: formation.name,
          teamRating: b.teamRating,
          chemistryScore: 100,
        })),
      );
      const botSlotRows = botTeams.flatMap((b) =>
        b.botInsert!.slots.map((s) => ({
          userTeamId: b.id,
          positionSlot: s.positionSlot,
          playerEditionId: s.playerEditionId,
        })),
      );
      for (let i = 0; i < botSlotRows.length; i += 500)
        await tx.insert(userTeamSlots).values(botSlotRows.slice(i, i + 500));
    }

    // Grupos + group_slots.
    await tx.insert(tournamentGroups).values(
      groupIds.map((id, g) => ({ id, roomId, label: GROUP_LABELS[g] })),
    );
    const gsRows = standingsByGroup.flatMap((table, g) =>
      table.map((s, idx) => ({
        groupId: groupIds[g],
        roomId,
        userTeamId: s.teamId,
        seedPos: idx + 1,
        played: s.played,
        won: s.won,
        drawn: s.drawn,
        lost: s.lost,
        goalsFor: s.gf,
        goalsAgainst: s.ga,
        points: s.points,
        rank: s.rank,
      })),
    );
    await tx.insert(groupSlots).values(gsRows);

    // Bracket.
    await tx.insert(bracketSlots).values(
      allBSlots.map((s) => ({
        id: s.id,
        roomId,
        round: s.round,
        slotIndex: s.slotIndex,
        teamAId: s.teamAId,
        teamBId: s.teamBId,
        nextSlotId: s.nextSlotId,
        nextSlotSide: s.nextSlotSide,
        matchId: s.matchId,
        winnerTeamId: s.winnerTeamId,
      })),
    );

    // Matches.
    const matchRows = memMatches.map((m) => ({
      id: m.id,
      roomId,
      teamAId: m.teamAId,
      teamBId: m.teamBId,
      scoreA: m.result.scoreA,
      scoreB: m.result.scoreB,
      events: m.result.events,
      stats: m.result.stats as MatchStats,
      round: m.round,
      groupId: m.groupId,
      bracketSlotId: m.bracketSlotId,
      matchOrder: m.matchOrder,
      simulationSeed: `${tournamentSeed}:${m.matchOrder}`,
      playedAt: null,
    }));
    for (let i = 0; i < matchRows.length; i += 200)
      await tx.insert(matches).values(matchRows.slice(i, i + 200));

    // Sala: a fase de partidos, playback en el primero.
    const startedAt = new Date();
    await tx
      .update(rooms)
      .set({
        state: 'matches',
        matchPhase: 'groups',
        tournamentSeed,
        currentMatchOrder: 0,
        playbackStartedAt: startedAt,
        simulatedAt: startedAt,
        awards,
      })
      .where(eq(rooms.id, roomId));
  });

  return {
    ok: true,
    data: {
      groupCount,
      matchCount: memMatches.length,
      teamCount: allTeams.length,
    },
  };
}
