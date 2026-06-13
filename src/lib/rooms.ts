import 'server-only';

import { and, eq } from 'drizzle-orm';

import { db } from '@/db';
import { roomPlayers, rooms, type RoomConfig } from '@/db/schema';
import { normalizeCode, randomCode } from '@/lib/room-code';

/** Config por defecto de una sala nueva. */
export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  draftSeconds: 180,
  teamSize: 11,
  matchFormat: 'bracket',
  worldCupIds: [],
  retries: 2,
  tournamentSize: 32,
  formation: '4-3-3',
};

/** Genera un código único (reintenta ante colisión). */
export async function generateUniqueCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomCode();
    const existing = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.code, code))
      .limit(1);
    if (existing.length === 0) return code;
  }
  throw new Error('No se pudo generar un código de sala único.');
}

export async function getRoomByCode(code: string) {
  const [room] = await db
    .select()
    .from(rooms)
    .where(eq(rooms.code, normalizeCode(code)))
    .limit(1);
  return room ?? null;
}

export async function getRoomPlayers(roomId: string) {
  return db
    .select()
    .from(roomPlayers)
    .where(eq(roomPlayers.roomId, roomId))
    .orderBy(roomPlayers.joinedAt);
}

export async function getMembership(roomId: string, userId: string) {
  const [m] = await db
    .select()
    .from(roomPlayers)
    .where(and(eq(roomPlayers.roomId, roomId), eq(roomPlayers.userId, userId)))
    .limit(1);
  return m ?? null;
}

/** Carga completa de una sala por código (sala + jugadores + el usuario actual). */
export async function loadRoom(code: string, userId: string) {
  const room = await getRoomByCode(code);
  if (!room) return null;
  const players = await getRoomPlayers(room.id);
  const me = players.find((p) => p.userId === userId) ?? null;
  return { room, players, me, isHost: room.hostUserId === userId };
}
