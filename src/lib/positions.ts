// Mapeo de tokens de posición de 7a0 → línea (GK/DEF/MID/FWD). Client+server safe.
import type { Position } from '@/db/schema';

export const POSITION_TOKEN_MAP: Record<string, Position> = {
  POR: 'GK',
  DFC: 'DEF',
  LD: 'DEF',
  LI: 'DEF',
  MC: 'MID',
  MD: 'MID',
  MI: 'MID',
  DC: 'FWD',
  ED: 'FWD',
  EI: 'FWD',
};

/**
 * Líneas en las que puede jugar una edición a partir de su posición detallada.
 * Ej: "MC/DC/ED" → ['MID','FWD']. Cae a `fallback` si no hay rawPosition.
 */
export function rawPositionLines(
  raw: string | null | undefined,
  fallback: Position,
): Position[] {
  if (!raw) return [fallback];
  const lines: Position[] = [];
  for (const tok of raw.split('/')) {
    const line = POSITION_TOKEN_MAP[tok.trim().toUpperCase()];
    if (line && !lines.includes(line)) lines.push(line);
  }
  return lines.length ? lines : [fallback];
}

/** Token por defecto cuando un jugador no tiene rawPosition. */
const LINE_DEFAULT_TOKEN: Record<Position, string> = {
  GK: 'POR',
  DEF: 'DFC',
  MID: 'MC',
  FWD: 'DC',
};

/**
 * Tokens de posición concretos de una edición (para matchear contra los slots).
 * Ej: "LI/DFC" → ['LI','DFC']. Sin rawPosition cae al token default de la línea.
 */
export function playerTokens(
  raw: string | null | undefined,
  line: Position,
): string[] {
  if (!raw) return [LINE_DEFAULT_TOKEN[line]];
  const toks = raw
    .split('/')
    .map((t) => t.trim().toUpperCase())
    .filter((t) => POSITION_TOKEN_MAP[t]);
  return toks.length ? [...new Set(toks)] : [LINE_DEFAULT_TOKEN[line]];
}

/** ¿El jugador (por sus tokens) puede ocupar un slot que acepta `accepts`? */
export function canFillSlot(tokens: string[], accepts: string[]): boolean {
  return accepts.some((a) => tokens.includes(a));
}
