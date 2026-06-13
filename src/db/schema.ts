// Schema Drizzle de Mundialazo.
//
// Dos mundos:
//   1) Datos históricos (worldCups, teams, players, playerEditions): seedeados
//      una sola vez desde el scrape de 7a0, read-only en runtime.
//   2) Datos de runtime (rooms, roomPlayers, userTeams, userTeamSlots, matches):
//      cambian durante una partida y se sincronizan vía Supabase Realtime.
//
// Los user_id apuntan a auth.users de Supabase (uuid). No ponemos FK explícita
// hacia auth.users porque vive en el schema `auth`, fuera del control de Drizzle.

import { relations, sql } from 'drizzle-orm';
import {
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// ──────────────────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────────────────

/** Posición normalizada (el scrape trae posiciones múltiples tipo "MC/MD" que
 *  se colapsan a una de estas cuatro líneas durante la normalización). */
export const positionEnum = pgEnum('position', ['GK', 'DEF', 'MID', 'FWD']);
export type Position = (typeof positionEnum.enumValues)[number];

/** Confederación de la selección, útil para bonus de química por región. */
export const confederationEnum = pgEnum('confederation', [
  'UEFA',
  'CONMEBOL',
  'CONCACAF',
  'CAF',
  'AFC',
  'OFC',
]);

/** Estado de la sala: máquina de estados del flujo de juego. */
export const roomStateEnum = pgEnum('room_state', [
  'lobby',
  'draft',
  'matches',
  'results',
]);

/** Sub-fase dentro de 'matches': fase de grupos o eliminatorias. */
export const matchPhaseEnum = pgEnum('match_phase', ['groups', 'knockouts']);

/** Rondas del bracket eliminatorio. */
export const bracketRoundEnum = pgEnum('bracket_round', ['R16', 'QF', 'SF', 'final']);

/** Ronda de un partido (grupos + eliminatorias). */
export const matchRoundEnum = pgEnum('match_round', [
  'group',
  'R16',
  'QF',
  'SF',
  'final',
]);

/** Grupos de la fase de grupos (8 grupos para 32 equipos). */
export const groupLabelEnum = pgEnum('group_label', [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
]);

// ──────────────────────────────────────────────────────────────────────────
// Tipos de columnas jsonb
// ──────────────────────────────────────────────────────────────────────────

/** Etiquetas de química de una player-edition. Ej: ['BRA', '1970', 'CONMEBOL']. */
export type ChemistryTags = string[];

/** Formato de enfrentamiento elegido por el host. */
export type MatchFormat = 'bracket' | 'round_robin' | 'battle_royale';

/** Config de la partida, guardada en rooms.config. */
export interface RoomConfig {
  draftSeconds: number;
  teamSize: number;
  matchFormat: MatchFormat;
  /** IDs de mundiales que entran al pool del draft. Vacío/ausente = todos. */
  worldCupIds?: string[];
  /** Re-rolls permitidos por jugador en el draft. */
  retries: number;
  /** Cantidad de equipos del torneo (real users + bots). */
  tournamentSize: number;
  /** Formación, ej. '4-3-3'. */
  formation: string;
}

/** Un evento de la simulación minuto a minuto. */
export interface MatchEvent {
  minute: number;
  type:
    | 'kickoff'
    | 'chance'
    | 'save'
    | 'goal'
    | 'assist'
    | 'yellow'
    | 'fulltime';
  /** player_edition_id involucrado (goleador, asistente, arquero…). */
  playerId?: string;
  /** 'a' | 'b' según el equipo del match. */
  team: 'a' | 'b';
  /** Texto narrado opcional (para el feed minuto a minuto). */
  note?: string;
}

/** Estadísticas agregadas de un partido (jsonb en matches.stats). */
export interface MatchSideStats {
  shots: number;
  onTarget: number;
  fouls: number;
  /** Posesión 0..100. */
  possession: number;
}
export interface MatchStats {
  a: MatchSideStats;
  b: MatchSideStats;
}

/** Premios del torneo (jsonb en rooms.awards). */
export interface TournamentAwards {
  championTeamId: string;
  runnerUpTeamId: string;
  mvp: { playerId: string; teamId: string; goals: number; assists: number };
  botinDeOro: { playerId: string; teamId: string; goals: number };
  momentoDelTorneo: {
    matchId: string;
    minute: number;
    playerId: string;
    teamId: string;
    note: string;
  } | null;
  equipoDecepcion: { teamId: string; teamRating: number; round: string } | null;
  totals: { matchesPlayed: number; totalGoals: number };
}

// ──────────────────────────────────────────────────────────────────────────
// Datos históricos (seed, read-only en runtime)
// ──────────────────────────────────────────────────────────────────────────

export const worldCups = pgTable('world_cups', {
  id: uuid('id').defaultRandom().primaryKey(),
  year: integer('year').notNull().unique(),
  host: text('host'),
  // FK a teams se agrega abajo vía relación lógica; la dejamos como uuid simple
  // para evitar ciclo de creación de tablas (teams referencia indirectamente).
  championTeamId: uuid('champion_team_id'),
});

export const teams = pgTable('teams', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  /** ISO 3166-1 alpha-3 (ej. 'BRA', 'ITA'), mapeado desde la bandera en la normalización. */
  countryCode: text('country_code'),
  flagUrl: text('flag_url'),
  confederation: confederationEnum('confederation'),
});

export const players = pgTable('players', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  photoUrl: text('photo_url'),
});

/** La tabla clave: una leyenda existe varias veces, una por Mundial jugado,
 *  cada una con su propio rating. "Pelé 70", "Pelé 62", "Pelé 58". */
export const playerEditions = pgTable(
  'player_editions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    worldCupId: uuid('world_cup_id')
      .notNull()
      .references(() => worldCups.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    position: positionEnum('position').notNull(),
    /** Posición detallada original de 7a0 (ej. 'MCO/MI', 'LD', 'DFC'), solo
     *  para mostrar/etiquetar slots; `position` (4 líneas) es la autoritativa. */
    rawPosition: text('raw_position'),
    /** 0–99. */
    rating: integer('rating').notNull(),
    /** Dorsal histórico, si está disponible. */
    shirtNumber: integer('shirt_number'),
    chemistryTags: jsonb('chemistry_tags').$type<ChemistryTags>().notNull().default([]),
  },
  (t) => [
    // Un jugador no se repite dentro de la misma edición de Mundial.
    uniqueIndex('player_editions_player_wc_uq').on(t.playerId, t.worldCupId),
  ],
);

// ──────────────────────────────────────────────────────────────────────────
// Runtime (cambia durante la partida, sincronizado vía Realtime)
// ──────────────────────────────────────────────────────────────────────────

export const rooms = pgTable('rooms', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** Código de 6 caracteres para compartir e invitar. */
  code: text('code').notNull().unique(),
  hostUserId: uuid('host_user_id').notNull(),
  state: roomStateEnum('state').notNull().default('lobby'),
  /** Sub-fase dentro de 'matches' (groups/knockouts). */
  matchPhase: matchPhaseEnum('match_phase'),
  /** Ronda eliminatoria que el host activó: null (recap grupos+octavos) |
   *  'QF' | 'SF' | 'final' | 'results'. playbackStartedAt marca su arranque. */
  knockoutRound: text('knockout_round'),
  config: jsonb('config').$type<RoomConfig>().notNull(),
  /** Seed determinístico del torneo (se setea al arrancar). */
  tournamentSeed: text('tournament_seed'),
  draftStartedAt: timestamp('draft_started_at', { withTimezone: true }),
  /** Puntero de playback: qué partido se está mirando (matchOrder 0..62). */
  currentMatchOrder: integer('current_match_order'),
  /** Inicio del playback del partido actual (reloj compartido). */
  playbackStartedAt: timestamp('playback_started_at', { withTimezone: true }),
  simulatedAt: timestamp('simulated_at', { withTimezone: true }),
  awards: jsonb('awards').$type<TournamentAwards>(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const roomPlayers = pgTable(
  'room_players',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    nickname: text('nickname').notNull(),
    /** Nombre del equipo del jugador ("Los Inmortales"); se define en el draft. */
    teamName: text('team_name'),
    joinedAt: timestamp('joined_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    draftComplete: integer('draft_complete').notNull().default(0),
  },
  (t) => [
    // Un usuario entra una sola vez a una sala.
    uniqueIndex('room_players_room_user_uq').on(t.roomId, t.userId),
  ],
);

export const userTeams = pgTable(
  'user_teams',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    /** Dueño del equipo. NULL para equipos bot (relleno del torneo). */
    userId: uuid('user_id'),
    /** Nombre visible del equipo ("Los Inmortales" o "Brasil 1970" para bots). */
    displayName: text('display_name').notNull().default(''),
    /** 1 si es un equipo bot generado para rellenar el torneo. */
    isBot: integer('is_bot').notNull().default(0),
    /** Selección rolleada (todo el XI sale de este (team, worldCup)). */
    sourceTeamId: uuid('source_team_id').references(() => teams.id),
    sourceWorldCupId: uuid('source_world_cup_id').references(() => worldCups.id),
    /** Re-rolls consumidos en el draft. */
    retriesUsed: integer('retries_used').notNull().default(0),
    /** Ej. '4-3-3'. */
    formation: text('formation').notNull(),
    /** Promedio de ratings del XI (cacheado). */
    teamRating: integer('team_rating').notNull().default(0),
    /** Multiplicador de química como centésimos (90–110). XI de una sola
     *  selección → siempre máximo (110). */
    chemistryScore: integer('chemistry_score').notNull().default(110),
  },
  (t) => [
    // Un usuario tiene un solo equipo por sala; los bots (userId NULL) no cuentan.
    uniqueIndex('user_teams_room_user_uq')
      .on(t.roomId, t.userId)
      .where(sql`${t.userId} is not null`),
  ],
);

export const userTeamSlots = pgTable(
  'user_team_slots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userTeamId: uuid('user_team_id')
      .notNull()
      .references(() => userTeams.id, { onDelete: 'cascade' }),
    /** Slot de la formación, ej. 'GK', 'DEF1', 'MID2', 'FWD3'. */
    positionSlot: text('position_slot').notNull(),
    playerEditionId: uuid('player_edition_id')
      .notNull()
      .references(() => playerEditions.id),
  },
  (t) => [
    uniqueIndex('user_team_slots_team_slot_uq').on(t.userTeamId, t.positionSlot),
  ],
);

export const matches = pgTable('matches', {
  id: uuid('id').defaultRandom().primaryKey(),
  roomId: uuid('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  teamAId: uuid('team_a_id')
    .notNull()
    .references(() => userTeams.id, { onDelete: 'cascade' }),
  teamBId: uuid('team_b_id')
    .notNull()
    .references(() => userTeams.id, { onDelete: 'cascade' }),
  scoreA: integer('score_a').notNull().default(0),
  scoreB: integer('score_b').notNull().default(0),
  events: jsonb('events').$type<MatchEvent[]>().notNull().default([]),
  stats: jsonb('stats').$type<MatchStats>(),
  /** Ronda del torneo. */
  round: matchRoundEnum('round').notNull().default('group'),
  /** Grupo (solo partidos de fase de grupos). */
  groupId: uuid('group_id').references(() => tournamentGroups.id, {
    onDelete: 'cascade',
  }),
  /** Slot del bracket (solo eliminatorias). */
  bracketSlotId: uuid('bracket_slot_id'),
  /** Orden global de playback 0..62. */
  matchOrder: integer('match_order').notNull().default(0),
  /** Seed determinístico para reproducir la simulación. */
  simulationSeed: text('simulation_seed').notNull(),
  playedAt: timestamp('played_at', { withTimezone: true }),
});

// ──────────────────────────────────────────────────────────────────────────
// Estructura del torneo (grupos + bracket)
// ──────────────────────────────────────────────────────────────────────────

export const tournamentGroups = pgTable(
  'tournament_groups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    label: groupLabelEnum('label').notNull(),
  },
  (t) => [uniqueIndex('tournament_groups_room_label_uq').on(t.roomId, t.label)],
);

/** Membresía de un equipo en un grupo + tabla de posiciones (cacheada). */
export const groupSlots = pgTable(
  'group_slots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => tournamentGroups.id, { onDelete: 'cascade' }),
    // Denormalizado para suscribir Realtime por sala.
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userTeamId: uuid('user_team_id')
      .notNull()
      .references(() => userTeams.id, { onDelete: 'cascade' }),
    seedPos: integer('seed_pos').notNull(),
    played: integer('played').notNull().default(0),
    won: integer('won').notNull().default(0),
    drawn: integer('drawn').notNull().default(0),
    lost: integer('lost').notNull().default(0),
    goalsFor: integer('goals_for').notNull().default(0),
    goalsAgainst: integer('goals_against').notNull().default(0),
    points: integer('points').notNull().default(0),
    /** Posición final en el grupo (1..4) tras desempates; null pre-sim. */
    rank: integer('rank'),
  },
  (t) => [uniqueIndex('group_slots_group_team_uq').on(t.groupId, t.userTeamId)],
);

/** Un cruce del bracket eliminatorio. nextSlot cablea el árbol. */
export const bracketSlots = pgTable(
  'bracket_slots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    round: bracketRoundEnum('round').notNull(),
    slotIndex: integer('slot_index').notNull(),
    teamAId: uuid('team_a_id').references(() => userTeams.id, {
      onDelete: 'set null',
    }),
    teamBId: uuid('team_b_id').references(() => userTeams.id, {
      onDelete: 'set null',
    }),
    /** Slot al que avanza el ganador (self-FK), y de qué lado entra. */
    nextSlotId: uuid('next_slot_id'),
    nextSlotSide: text('next_slot_side'),
    matchId: uuid('match_id'),
    winnerTeamId: uuid('winner_team_id').references(() => userTeams.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    uniqueIndex('bracket_slots_room_round_idx_uq').on(
      t.roomId,
      t.round,
      t.slotIndex,
    ),
  ],
);

// ──────────────────────────────────────────────────────────────────────────
// Tipos inferidos (para usar en el resto de la app)
// ──────────────────────────────────────────────────────────────────────────

export type WorldCup = typeof worldCups.$inferSelect;
export type Team = typeof teams.$inferSelect;
export type Player = typeof players.$inferSelect;
export type PlayerEdition = typeof playerEditions.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type RoomPlayer = typeof roomPlayers.$inferSelect;
export type UserTeam = typeof userTeams.$inferSelect;
export type UserTeamSlot = typeof userTeamSlots.$inferSelect;
export type Match = typeof matches.$inferSelect;
export type TournamentGroup = typeof tournamentGroups.$inferSelect;
export type GroupSlot = typeof groupSlots.$inferSelect;
export type BracketSlot = typeof bracketSlots.$inferSelect;

export type NewWorldCup = typeof worldCups.$inferInsert;
export type NewTeam = typeof teams.$inferInsert;
export type NewPlayer = typeof players.$inferInsert;
export type NewPlayerEdition = typeof playerEditions.$inferInsert;

// ──────────────────────────────────────────────────────────────────────────
// Relations (query API relacional de Drizzle)
// ──────────────────────────────────────────────────────────────────────────

export const worldCupsRelations = relations(worldCups, ({ many }) => ({
  editions: many(playerEditions),
}));

export const teamsRelations = relations(teams, ({ many }) => ({
  editions: many(playerEditions),
}));

export const playersRelations = relations(players, ({ many }) => ({
  editions: many(playerEditions),
}));

export const playerEditionsRelations = relations(playerEditions, ({ one }) => ({
  player: one(players, {
    fields: [playerEditions.playerId],
    references: [players.id],
  }),
  worldCup: one(worldCups, {
    fields: [playerEditions.worldCupId],
    references: [worldCups.id],
  }),
  team: one(teams, {
    fields: [playerEditions.teamId],
    references: [teams.id],
  }),
}));

export const roomsRelations = relations(rooms, ({ many }) => ({
  players: many(roomPlayers),
  teams: many(userTeams),
  matches: many(matches),
}));

export const roomPlayersRelations = relations(roomPlayers, ({ one }) => ({
  room: one(rooms, {
    fields: [roomPlayers.roomId],
    references: [rooms.id],
  }),
}));

export const userTeamsRelations = relations(userTeams, ({ one, many }) => ({
  room: one(rooms, {
    fields: [userTeams.roomId],
    references: [rooms.id],
  }),
  slots: many(userTeamSlots),
}));

export const userTeamSlotsRelations = relations(userTeamSlots, ({ one }) => ({
  userTeam: one(userTeams, {
    fields: [userTeamSlots.userTeamId],
    references: [userTeams.id],
  }),
  playerEdition: one(playerEditions, {
    fields: [userTeamSlots.playerEditionId],
    references: [playerEditions.id],
  }),
}));

export const matchesRelations = relations(matches, ({ one }) => ({
  room: one(rooms, {
    fields: [matches.roomId],
    references: [rooms.id],
  }),
  teamA: one(userTeams, {
    fields: [matches.teamAId],
    references: [userTeams.id],
    relationName: 'teamA',
  }),
  teamB: one(userTeams, {
    fields: [matches.teamBId],
    references: [userTeams.id],
    relationName: 'teamB',
  }),
  group: one(tournamentGroups, {
    fields: [matches.groupId],
    references: [tournamentGroups.id],
  }),
}));

export const tournamentGroupsRelations = relations(
  tournamentGroups,
  ({ one, many }) => ({
    room: one(rooms, {
      fields: [tournamentGroups.roomId],
      references: [rooms.id],
    }),
    slots: many(groupSlots),
  }),
);

export const groupSlotsRelations = relations(groupSlots, ({ one }) => ({
  group: one(tournamentGroups, {
    fields: [groupSlots.groupId],
    references: [tournamentGroups.id],
  }),
  userTeam: one(userTeams, {
    fields: [groupSlots.userTeamId],
    references: [userTeams.id],
  }),
}));

export const bracketSlotsRelations = relations(bracketSlots, ({ one }) => ({
  room: one(rooms, {
    fields: [bracketSlots.roomId],
    references: [rooms.id],
  }),
  teamA: one(userTeams, {
    fields: [bracketSlots.teamAId],
    references: [userTeams.id],
    relationName: 'bracketTeamA',
  }),
  teamB: one(userTeams, {
    fields: [bracketSlots.teamBId],
    references: [userTeams.id],
    relationName: 'bracketTeamB',
  }),
}));
