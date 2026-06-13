'use server';

import { randomUUID } from 'node:crypto';

import { requireUserId } from '@/lib/auth';
import { getRoomByCode } from '@/lib/rooms';
import { runTournament, type TournamentRunResult } from '@/lib/tournament/run';

import type { ActionResult } from './rooms';

/** Arranca el torneo: simula todo (grupos + bracket) y pasa a 'matches'. Host. */
export async function startTournament(input: {
  code: string;
}): Promise<ActionResult<TournamentRunResult>> {
  try {
    const userId = await requireUserId();
    const room = await getRoomByCode(input.code);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.hostUserId !== userId)
      return { ok: false, error: 'Solo el host puede arrancar el torneo.' };
    if (room.state !== 'draft')
      return { ok: false, error: 'El torneo ya arrancó o no es el momento.' };

    const r = await runTournament({
      roomId: room.id,
      config: room.config,
      tournamentSeed: randomUUID(),
    });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, data: r.data };
  } catch (e) {
    console.error('[startTournament]', e);
    return { ok: false, error: 'No se pudo arrancar el torneo.' };
  }
}
