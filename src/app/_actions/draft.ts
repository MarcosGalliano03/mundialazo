'use server';

import { requireUserId } from '@/lib/auth';
import {
  confirmXIForUser,
  getDraftState,
  pickPlayer as pickPlayerLib,
  removeSlotForUser,
  rollForUser,
  type DraftState,
  type PlacedSlot,
  type RolledSquad,
} from '@/lib/draft';
import { getMembership, getRoomByCode } from '@/lib/rooms';

import type { ActionResult } from './rooms';

type DraftCtx =
  | { ok: true; userId: string; room: NonNullable<Awaited<ReturnType<typeof getRoomByCode>>> }
  | { ok: false; error: string };

async function inDraft(code: string): Promise<DraftCtx> {
  const userId = await requireUserId();
  const room = await getRoomByCode(code);
  if (!room) return { ok: false, error: 'Sala no encontrada.' };
  if (room.state !== 'draft') return { ok: false, error: 'El draft no está activo.' };
  if (!(await getMembership(room.id, userId)))
    return { ok: false, error: 'No estás en la sala.' };
  return { ok: true, userId, room };
}

/** Tira (o re-tira) una selección. */
export async function rollSquad(input: {
  code: string;
}): Promise<ActionResult<{ roll: RolledSquad; retriesLeft: number }>> {
  try {
    const ctx = await inDraft(input.code);
    if (!ctx.ok) return { ok: false, error: ctx.error };
    const r = await rollForUser({
      roomId: ctx.room.id,
      userId: ctx.userId,
      config: ctx.room.config,
    });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, data: { roll: r.roll, retriesLeft: r.retriesLeft } };
  } catch (e) {
    console.error('[rollSquad]', e);
    return { ok: false, error: 'No se pudo tirar.' };
  }
}

/** Elige un jugador de la tirada actual y lo ubica en un slot. */
export async function pickPlayer(input: {
  code: string;
  playerEditionId: string;
  positionSlot: string;
}): Promise<ActionResult<{ placed: PlacedSlot[]; complete: boolean }>> {
  try {
    const ctx = await inDraft(input.code);
    if (!ctx.ok) return { ok: false, error: ctx.error };
    const r = await pickPlayerLib({
      roomId: ctx.room.id,
      userId: ctx.userId,
      config: ctx.room.config,
      playerEditionId: input.playerEditionId,
      positionSlot: input.positionSlot,
    });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, data: { placed: r.placed, complete: r.complete } };
  } catch (e) {
    console.error('[pickPlayer]', e);
    return { ok: false, error: 'No se pudo agregar el jugador.' };
  }
}

/** Saca un jugador del XI. */
export async function removeSlot(input: {
  code: string;
  positionSlot: string;
}): Promise<ActionResult<{ placed: PlacedSlot[] }>> {
  try {
    const ctx = await inDraft(input.code);
    if (!ctx.ok) return { ok: false, error: ctx.error };
    const r = await removeSlotForUser({
      roomId: ctx.room.id,
      userId: ctx.userId,
      positionSlot: input.positionSlot,
    });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, data: { placed: r.placed } };
  } catch (e) {
    console.error('[removeSlot]', e);
    return { ok: false, error: 'No se pudo sacar el jugador.' };
  }
}

/** Confirma el XI y marca listo. */
export async function confirmXI(input: {
  code: string;
  teamName: string;
}): Promise<ActionResult<{ teamRating: number }>> {
  try {
    const ctx = await inDraft(input.code);
    if (!ctx.ok) return { ok: false, error: ctx.error };
    const r = await confirmXIForUser({
      roomId: ctx.room.id,
      userId: ctx.userId,
      config: ctx.room.config,
      teamName: input.teamName,
    });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, data: { teamRating: r.teamRating } };
  } catch (e) {
    console.error('[confirmXI]', e);
    return { ok: false, error: 'No se pudo confirmar.' };
  }
}

/** Estado del draft (para hidratar/reconectar). */
export async function getDraft(input: {
  code: string;
}): Promise<ActionResult<DraftState>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const data = await getDraftState({
      roomId: room.id,
      userId,
      config: room.config,
    });
    return { ok: true, data };
  } catch (e) {
    console.error('[getDraft]', e);
    return { ok: false, error: 'No se pudo cargar el draft.' };
  }
}
