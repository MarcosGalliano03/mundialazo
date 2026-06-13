import 'server-only';

import { and, asc, eq, inArray } from 'drizzle-orm';

import { db } from '@/db';
import {
  bracketSlots,
  groupSlots,
  matches,
  playerEditions,
  players,
  teams,
  tournamentGroups,
  userTeams,
  userTeamSlots,
  worldCups,
  type MatchEvent,
  type MatchStats,
  type Position,
  type TournamentAwards,
} from '@/db/schema';

export interface TeamView {
  id: string;
  name: string;
  flag: string | null;
  isBot: boolean;
}

export interface XIPlayer {
  positionSlot: string;
  name: string;
  position: Position;
  rating: number;
  sourceCode: string | null;
  sourceYear: number | null;
}

export interface MatchView {
  id: string;
  matchOrder: number;
  round: string;
  scoreA: number;
  scoreB: number;
  events: MatchEvent[];
  stats: MatchStats | null;
  teamA: TeamView;
  teamB: TeamView;
  xiA: XIPlayer[];
  xiB: XIPlayer[];
}

/** Display de varios equipos (nombre + bandera de la selección fuente). */
export async function getTeamViews(
  teamIds: string[],
): Promise<Map<string, TeamView>> {
  if (teamIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: userTeams.id,
      name: userTeams.displayName,
      isBot: userTeams.isBot,
      flag: teams.flagUrl,
    })
    .from(userTeams)
    .leftJoin(teams, eq(userTeams.sourceTeamId, teams.id))
    .where(inArray(userTeams.id, teamIds));
  return new Map(
    rows.map((r) => [
      r.id,
      { id: r.id, name: r.name, flag: r.flag, isBot: r.isBot === 1 },
    ]),
  );
}

const LINE_ORDER: Record<Position, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

/** El XI de un equipo, con la fuente (selección+año) de cada jugador. */
export async function getXI(userTeamId: string): Promise<XIPlayer[]> {
  const rows = await db
    .select({
      positionSlot: userTeamSlots.positionSlot,
      name: players.name,
      position: playerEditions.position,
      rating: playerEditions.rating,
      sourceCode: teams.countryCode,
      sourceYear: worldCups.year,
    })
    .from(userTeamSlots)
    .innerJoin(playerEditions, eq(userTeamSlots.playerEditionId, playerEditions.id))
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .innerJoin(teams, eq(playerEditions.teamId, teams.id))
    .innerJoin(worldCups, eq(playerEditions.worldCupId, worldCups.id))
    .where(eq(userTeamSlots.userTeamId, userTeamId));
  return rows.sort((a, b) => LINE_ORDER[a.position] - LINE_ORDER[b.position]);
}

/** Un partido por su orden de playback, con equipos y alineaciones. */
export async function getMatchByOrder(
  roomId: string,
  matchOrder: number,
): Promise<MatchView | null> {
  const [m] = await db
    .select()
    .from(matches)
    .where(and(eq(matches.roomId, roomId), eq(matches.matchOrder, matchOrder)))
    .limit(1);
  if (!m) return null;
  const views = await getTeamViews([m.teamAId, m.teamBId]);
  const [xiA, xiB] = await Promise.all([getXI(m.teamAId), getXI(m.teamBId)]);
  return {
    id: m.id,
    matchOrder: m.matchOrder,
    round: m.round,
    scoreA: m.scoreA,
    scoreB: m.scoreB,
    events: m.events,
    stats: m.stats,
    teamA: views.get(m.teamAId)!,
    teamB: views.get(m.teamBId)!,
    xiA,
    xiB,
  };
}

// ── Bracket + grupos ──

export interface GroupStandingRow {
  teamId: string;
  name: string;
  flag: string | null;
  rank: number | null;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}
export interface GroupView {
  label: string;
  rows: GroupStandingRow[];
}
export interface BracketSlotView {
  id: string;
  round: string;
  slotIndex: number;
  teamA: TeamView | null;
  teamB: TeamView | null;
  scoreA: number | null;
  scoreB: number | null;
  winnerTeamId: string | null;
  matchOrder: number | null;
}
export interface BracketView {
  groups: GroupView[];
  bracket: BracketSlotView[];
}

export async function getBracketView(roomId: string): Promise<BracketView> {
  // Grupos
  const groupRows = await db
    .select({
      label: tournamentGroups.label,
      teamId: groupSlots.userTeamId,
      rank: groupSlots.rank,
      played: groupSlots.played,
      won: groupSlots.won,
      drawn: groupSlots.drawn,
      lost: groupSlots.lost,
      goalsFor: groupSlots.goalsFor,
      goalsAgainst: groupSlots.goalsAgainst,
      points: groupSlots.points,
      name: userTeams.displayName,
      flag: teams.flagUrl,
    })
    .from(groupSlots)
    .innerJoin(tournamentGroups, eq(groupSlots.groupId, tournamentGroups.id))
    .innerJoin(userTeams, eq(groupSlots.userTeamId, userTeams.id))
    .leftJoin(teams, eq(userTeams.sourceTeamId, teams.id))
    .where(eq(groupSlots.roomId, roomId))
    .orderBy(asc(tournamentGroups.label), asc(groupSlots.rank));

  const groupsMap = new Map<string, GroupView>();
  for (const r of groupRows) {
    if (!groupsMap.has(r.label))
      groupsMap.set(r.label, { label: r.label, rows: [] });
    groupsMap.get(r.label)!.rows.push({
      teamId: r.teamId,
      name: r.name,
      flag: r.flag,
      rank: r.rank,
      played: r.played,
      won: r.won,
      drawn: r.drawn,
      lost: r.lost,
      goalsFor: r.goalsFor,
      goalsAgainst: r.goalsAgainst,
      points: r.points,
    });
  }

  // Bracket
  const bRows = await db
    .select({
      id: bracketSlots.id,
      round: bracketSlots.round,
      slotIndex: bracketSlots.slotIndex,
      teamAId: bracketSlots.teamAId,
      teamBId: bracketSlots.teamBId,
      winnerTeamId: bracketSlots.winnerTeamId,
      scoreA: matches.scoreA,
      scoreB: matches.scoreB,
      matchOrder: matches.matchOrder,
    })
    .from(bracketSlots)
    .leftJoin(matches, eq(bracketSlots.matchId, matches.id))
    .where(eq(bracketSlots.roomId, roomId));

  const teamIds = new Set<string>();
  for (const b of bRows) {
    if (b.teamAId) teamIds.add(b.teamAId);
    if (b.teamBId) teamIds.add(b.teamBId);
  }
  const views = await getTeamViews([...teamIds]);

  const bracket: BracketSlotView[] = bRows
    .map((b) => ({
      id: b.id,
      round: b.round,
      slotIndex: b.slotIndex,
      teamA: b.teamAId ? (views.get(b.teamAId) ?? null) : null,
      teamB: b.teamBId ? (views.get(b.teamBId) ?? null) : null,
      scoreA: b.scoreA,
      scoreB: b.scoreB,
      winnerTeamId: b.winnerTeamId,
      matchOrder: b.matchOrder,
    }))
    .sort((a, b) => a.slotIndex - b.slotIndex);

  return { groups: [...groupsMap.values()], bracket };
}

// ── Presentación (tu grupo + octavos + épicos) ──

export interface GroupMatch {
  teamA: TeamView;
  teamB: TeamView;
  scoreA: number;
  scoreB: number;
}
export interface MyGroupView {
  label: string;
  standings: GroupStandingRow[];
  matches: GroupMatch[];
}
export interface EpicSlot {
  matchOrder: number;
  round: string;
  teamA: TeamView | null;
  teamB: TeamView | null;
  scoreA: number | null;
  scoreB: number | null;
}
export interface PresentationData {
  myGroup: MyGroupView | null;
  r16: BracketSlotView[];
  epic: EpicSlot[];
}

const EPIC_ROUND_ORDER: Record<string, number> = { QF: 0, SF: 1, final: 2 };

export async function getPresentation(
  roomId: string,
  userId: string,
): Promise<PresentationData> {
  const bracket = await getBracketView(roomId);

  // Mi grupo (el del equipo del usuario).
  let myGroup: MyGroupView | null = null;
  const [team] = await db
    .select({ id: userTeams.id })
    .from(userTeams)
    .where(and(eq(userTeams.roomId, roomId), eq(userTeams.userId, userId)))
    .limit(1);
  if (team) {
    const g = bracket.groups.find((gr) =>
      gr.rows.some((r) => r.teamId === team.id),
    );
    if (g) {
      const [grp] = await db
        .select({ id: tournamentGroups.id })
        .from(tournamentGroups)
        .where(
          and(
            eq(tournamentGroups.roomId, roomId),
            eq(tournamentGroups.label, g.label as 'A'),
          ),
        )
        .limit(1);
      const mrows = grp
        ? await db
            .select({
              teamAId: matches.teamAId,
              teamBId: matches.teamBId,
              scoreA: matches.scoreA,
              scoreB: matches.scoreB,
            })
            .from(matches)
            .where(and(eq(matches.roomId, roomId), eq(matches.groupId, grp.id)))
            .orderBy(asc(matches.matchOrder))
        : [];
      const tids = new Set<string>();
      mrows.forEach((m) => {
        tids.add(m.teamAId);
        tids.add(m.teamBId);
      });
      const views = await getTeamViews([...tids]);
      myGroup = {
        label: g.label,
        standings: g.rows,
        matches: mrows.map((m) => ({
          teamA: views.get(m.teamAId)!,
          teamB: views.get(m.teamBId)!,
          scoreA: m.scoreA,
          scoreB: m.scoreB,
        })),
      };
    }
  }

  const r16 = bracket.bracket
    .filter((b) => b.round === 'R16')
    .sort((a, b) => a.slotIndex - b.slotIndex);

  const epic: EpicSlot[] = bracket.bracket
    .filter((b) => b.round in EPIC_ROUND_ORDER)
    .sort(
      (a, b) =>
        EPIC_ROUND_ORDER[a.round] - EPIC_ROUND_ORDER[b.round] ||
        a.slotIndex - b.slotIndex,
    )
    .map((b) => ({
      matchOrder: b.matchOrder ?? 0,
      round: b.round,
      teamA: b.teamA,
      teamB: b.teamB,
      scoreA: b.scoreA,
      scoreB: b.scoreB,
    }));

  return { myGroup, r16, epic };
}

// ── Premios ──

export interface AwardsView {
  champion: TeamView | null;
  runnerUp: TeamView | null;
  mvp: { name: string; team: TeamView | null; goals: number; assists: number } | null;
  botin: { name: string; team: TeamView | null; goals: number } | null;
  momento: { note: string; minute: number; sourceLabel: string | null } | null;
  decepcion: { team: TeamView | null; teamRating: number; round: string } | null;
  totals: { matchesPlayed: number; totalGoals: number };
  raw: TournamentAwards;
}

async function playerName(editionId: string): Promise<string> {
  const [r] = await db
    .select({ name: players.name })
    .from(playerEditions)
    .innerJoin(players, eq(playerEditions.playerId, players.id))
    .where(eq(playerEditions.id, editionId))
    .limit(1);
  return r?.name ?? '—';
}

export async function getAwardsView(
  awards: TournamentAwards,
): Promise<AwardsView> {
  const teamIds = [
    awards.championTeamId,
    awards.runnerUpTeamId,
    awards.mvp.teamId,
    awards.botinDeOro.teamId,
    awards.equipoDecepcion?.teamId,
  ].filter(Boolean) as string[];
  const views = await getTeamViews([...new Set(teamIds)]);

  const [mvpName, botinName] = await Promise.all([
    playerName(awards.mvp.playerId),
    playerName(awards.botinDeOro.playerId),
  ]);

  return {
    champion: views.get(awards.championTeamId) ?? null,
    runnerUp: views.get(awards.runnerUpTeamId) ?? null,
    mvp: {
      name: mvpName,
      team: views.get(awards.mvp.teamId) ?? null,
      goals: awards.mvp.goals,
      assists: awards.mvp.assists,
    },
    botin: {
      name: botinName,
      team: views.get(awards.botinDeOro.teamId) ?? null,
      goals: awards.botinDeOro.goals,
    },
    momento: awards.momentoDelTorneo
      ? {
          note: awards.momentoDelTorneo.note,
          minute: awards.momentoDelTorneo.minute,
          sourceLabel: null,
        }
      : null,
    decepcion: awards.equipoDecepcion
      ? {
          team: views.get(awards.equipoDecepcion.teamId) ?? null,
          teamRating: awards.equipoDecepcion.teamRating,
          round: awards.equipoDecepcion.round,
        }
      : null,
    totals: awards.totals,
    raw: awards,
  };
}
