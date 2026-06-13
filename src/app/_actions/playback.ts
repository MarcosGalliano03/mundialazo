'use server';

import { count, eq, sql } from 'drizzle-orm';

import { db } from '@/db';
import { matches, rooms } from '@/db/schema';
import { requireUserId } from '@/lib/auth';
import { getRoomByCode } from '@/lib/rooms';
import { getMatchByOrder, type MatchView } from '@/lib/tournament-read';

import type { ActionResult } from './rooms';

async function matchCountOf(roomId: string): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(matches)
    .where(eq(matches.roomId, roomId));
  return r.n;
}

export interface WatchSnapshot {
  state: string;
  knockoutRound: string | null;
  isHost: boolean;
}

export async function getWatchSnapshot(input: {
  code: string;
}): Promise<ActionResult<WatchSnapshot>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    return {
      ok: true,
      data: {
        state: room.state,
        knockoutRound: room.knockoutRound,
        isHost: room.hostUserId === userId,
      },
    };
  } catch (e) {
    console.error('[getWatchSnapshot]', e);
    return { ok: false, error: 'No se pudo cargar el estado.' };
  }
}

/** El host arranca una etapa eliminatoria (o pasa a resultados). */
export async function advanceStage(input: {
  code: string;
  stage: 'QF' | 'SF' | 'final' | 'results';
}): Promise<ActionResult<{ stage: string }>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.hostUserId !== userId)
      return { ok: false, error: 'Solo el host controla las etapas.' };

    if (input.stage === 'results') {
      await db.update(rooms).set({ state: 'results' }).where(eq(rooms.id, room.id));
    } else {
      await db
        .update(rooms)
        .set({
          knockoutRound: input.stage,
          matchPhase: 'knockouts',
          // now() de la DB para que el elapsed (que se calcula con DB now())
          // sea consistente y no haya desfase entre relojes.
          playbackStartedAt: sql`now()`,
        })
        .where(eq(rooms.id, room.id));
    }
    return { ok: true, data: { stage: input.stage } };
  } catch (e) {
    console.error('[advanceStage]', e);
    return { ok: false, error: 'No se pudo avanzar de etapa.' };
  }
}

export async function getMatchView(input: {
  code: string;
  matchOrder: number;
}): Promise<ActionResult<MatchView | null>> {
  try {
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const m = await getMatchByOrder(room.id, input.matchOrder);
    return { ok: true, data: m };
  } catch (e) {
    console.error('[getMatchView]', e);
    return { ok: false, error: 'No se pudo cargar el partido.' };
  }
}

/** Mueve el puntero de playback (host). matchOrder en rango → reinicia el reloj. */
export async function advancePlayback(input: {
  code: string;
  matchOrder: number;
}): Promise<ActionResult<{ currentMatchOrder: number }>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.hostUserId !== userId)
      return { ok: false, error: 'Solo el host controla la reproducción.' };
    const total = await matchCountOf(room.id);
    const order = Math.max(0, Math.min(total - 1, input.matchOrder));
    await db
      .update(rooms)
      .set({ currentMatchOrder: order, playbackStartedAt: new Date() })
      .where(eq(rooms.id, room.id));
    return { ok: true, data: { currentMatchOrder: order } };
  } catch (e) {
    console.error('[advancePlayback]', e);
    return { ok: false, error: 'No se pudo avanzar.' };
  }
}

/** Reinicia la reproducción del partido actual (host). */
export async function restartPlayback(input: {
  code: string;
}): Promise<ActionResult<null>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.hostUserId !== userId)
      return { ok: false, error: 'Solo el host controla la reproducción.' };
    await db
      .update(rooms)
      .set({ playbackStartedAt: new Date() })
      .where(eq(rooms.id, room.id));
    return { ok: true, data: null };
  } catch (e) {
    console.error('[restartPlayback]', e);
    return { ok: false, error: 'No se pudo reiniciar.' };
  }
}

/** Pasa a la pantalla de resultados (host). */
export async function goToResults(input: {
  code: string;
}): Promise<ActionResult<null>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.hostUserId !== userId)
      return { ok: false, error: 'Solo el host puede cerrar el torneo.' };
    await db.update(rooms).set({ state: 'results' }).where(eq(rooms.id, room.id));
    return { ok: true, data: null };
  } catch (e) {
    console.error('[goToResults]', e);
    return { ok: false, error: 'No se pudo ir a resultados.' };
  }
}
