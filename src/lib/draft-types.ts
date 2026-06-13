// Tipos del draft compartidos entre server (draft.ts) y client (draft-client).
import type { Position } from '@/db/schema';

export interface SquadEdition {
  id: string;
  name: string;
  position: Position;
  rawPosition: string | null;
  /** Tokens de posición concretos del jugador (ej. ['LI','DFC']). */
  tokens: string[];
  rating: number;
  shirtNumber: number | null;
}

export interface RolledSquad {
  source: {
    teamId: string;
    worldCupId: string;
    teamName: string;
    countryCode: string | null;
    flagUrl: string | null;
    confederation: string | null;
    year: number;
    ovr: number;
  };
  editions: SquadEdition[];
}

/** Un jugador ya colocado en el XI (mezcla de selecciones). */
export interface PlacedSlot {
  positionSlot: string;
  playerEditionId: string;
  name: string;
  position: Position;
  rating: number;
  sourceCode: string | null;
  sourceYear: number | null;
}

/** Estado completo del draft de un jugador. */
export interface DraftState {
  /** Tirada activa (selección actual de la que podés elegir UN jugador). */
  roll: RolledSquad | null;
  /** Jugadores ya colocados. */
  placed: PlacedSlot[];
  retriesLeft: number;
  formation: string;
  complete: boolean;
  displayName: string;
}
