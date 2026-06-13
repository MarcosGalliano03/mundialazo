'use server';

import { and, eq } from 'drizzle-orm';

import { db } from '@/db';
import { roomPlayers, rooms, type RoomConfig } from '@/db/schema';
import { requireUserId } from '@/lib/auth';
import {
  DEFAULT_ROOM_CONFIG,
  generateUniqueCode,
  getRoomByCode,
} from '@/lib/rooms';

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

function cleanName(raw: string, fallback = ''): string {
  return (raw ?? '').trim().slice(0, 24) || fallback;
}

/** Crea una sala y mete al creador como host. */
export async function createRoom(input: {
  nickname: string;
  config?: Partial<RoomConfig>;
}): Promise<ActionResult<{ roomId: string; code: string }>> {
  try {
    const userId = await requireUserId();
    const nickname = cleanName(input.nickname);
    if (!nickname) return { ok: false, error: 'Poné un nickname.' };

    const code = await generateUniqueCode();
    const config: RoomConfig = { ...DEFAULT_ROOM_CONFIG, ...(input.config ?? {}) };

    const [room] = await db
      .insert(rooms)
      .values({ code, hostUserId: userId, state: 'lobby', config })
      .returning({ id: rooms.id, code: rooms.code });

    await db.insert(roomPlayers).values({
      roomId: room.id,
      userId,
      nickname,
    });

    return { ok: true, data: { roomId: room.id, code: room.code } };
  } catch (e) {
    console.error('[createRoom]', e);
    return { ok: false, error: 'No se pudo crear la sala.' };
  }
}

/** Une al usuario actual a una sala por código. Idempotente (actualiza nickname). */
export async function joinRoom(input: {
  code: string;
  nickname: string;
}): Promise<ActionResult<{ roomId: string; code: string; state: string }>> {
  try {
    const userId = await requireUserId();
    const nickname = cleanName(input.nickname);
    if (!nickname) return { ok: false, error: 'Poné un nickname.' };

    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'No existe una sala con ese código.' };

    // Upsert por (roomId, userId).
    const [existing] = await db
      .select({ id: roomPlayers.id })
      .from(roomPlayers)
      .where(
        and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, userId)),
      )
      .limit(1);

    if (existing) {
      await db
        .update(roomPlayers)
        .set({ nickname })
        .where(eq(roomPlayers.id, existing.id));
    } else {
      if (room.state !== 'lobby') {
        return { ok: false, error: 'La partida ya arrancó.' };
      }
      await db.insert(roomPlayers).values({ roomId: room.id, userId, nickname });
    }

    return {
      ok: true,
      data: { roomId: room.id, code: room.code, state: room.state },
    };
  } catch (e) {
    console.error('[joinRoom]', e);
    return { ok: false, error: 'No se pudo unir a la sala.' };
  }
}

/** Actualiza la config de la sala. Solo el host, solo en lobby. */
export async function updateConfig(input: {
  code: string;
  config: Partial<RoomConfig>;
}): Promise<ActionResult<{ config: RoomConfig }>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.hostUserId !== userId)
      return { ok: false, error: 'Solo el host puede cambiar la config.' };
    if (room.state !== 'lobby')
      return { ok: false, error: 'La config solo se cambia en el lobby.' };

    const next: RoomConfig = { ...room.config, ...input.config };
    await db.update(rooms).set({ config: next }).where(eq(rooms.id, room.id));
    return { ok: true, data: { config: next } };
  } catch (e) {
    console.error('[updateConfig]', e);
    return { ok: false, error: 'No se pudo actualizar la config.' };
  }
}

export interface LobbySnapshot {
  state: string;
  hostUserId: string;
  config: RoomConfig;
  players: {
    userId: string;
    nickname: string;
    teamName: string | null;
    draftComplete: number;
  }[];
}

/** Snapshot del lobby para refrescar ante cambios de Realtime. */
export async function getLobby(input: {
  code: string;
}): Promise<ActionResult<LobbySnapshot>> {
  try {
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const players = await db
      .select({
        userId: roomPlayers.userId,
        nickname: roomPlayers.nickname,
        teamName: roomPlayers.teamName,
        draftComplete: roomPlayers.draftComplete,
      })
      .from(roomPlayers)
      .where(eq(roomPlayers.roomId, room.id))
      .orderBy(roomPlayers.joinedAt);
    return {
      ok: true,
      data: {
        state: room.state,
        hostUserId: room.hostUserId,
        config: room.config,
        players,
      },
    };
  } catch (e) {
    console.error('[getLobby]', e);
    return { ok: false, error: 'No se pudo cargar el lobby.' };
  }
}

/** Arranca el draft: lobby → draft. Solo el host. */
export async function startDraft(input: {
  code: string;
}): Promise<ActionResult<{ state: string }>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.hostUserId !== userId)
      return { ok: false, error: 'Solo el host puede arrancar.' };
    if (room.state !== 'lobby')
      return { ok: false, error: 'El draft ya arrancó.' };

    await db
      .update(rooms)
      .set({ state: 'draft', draftStartedAt: new Date() })
      .where(eq(rooms.id, room.id));
    return { ok: true, data: { state: 'draft' } };
  } catch (e) {
    console.error('[startDraft]', e);
    return { ok: false, error: 'No se pudo arrancar el draft.' };
  }
}

/** Setea el nombre de equipo del jugador en la sala. */
export async function setTeamName(input: {
  code: string;
  teamName: string;
}): Promise<ActionResult<{ teamName: string }>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const teamName = cleanName(input.teamName);
    await db
      .update(roomPlayers)
      .set({ teamName: teamName || null })
      .where(
        and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, userId)),
      );
    return { ok: true, data: { teamName } };
  } catch (e) {
    console.error('[setTeamName]', e);
    return { ok: false, error: 'No se pudo guardar el nombre del equipo.' };
  }
}
