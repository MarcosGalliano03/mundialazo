// Tipos puros del motor de simulación (sin DB).
import type { MatchEvent, MatchStats, Position } from '@/db/schema';

/** Un jugador en el XI para simular: id de la edición, línea y rating. */
export interface SimPlayer {
  id: string;
  position: Position;
  rating: number;
  name: string;
}

/** Un equipo listo para simular. */
export interface SimTeam {
  id: string;
  name: string;
  /** Química como centésimos (90–110). */
  chemistry: number;
  xi: SimPlayer[];
}

export interface SimInput {
  seed: string;
  teamA: SimTeam;
  teamB: SimTeam;
  /** Si false, se resuelve un ganador (eliminatorias). */
  allowDraw: boolean;
}

export interface SimResult {
  events: MatchEvent[];
  scoreA: number;
  scoreB: number;
  stats: MatchStats;
  /** 'a' | 'b' — ganador definido (en knockouts siempre hay). */
  winner: 'a' | 'b' | null;
  /** True si se decidió por ET/penales. */
  decidedOnPenalties: boolean;
}
