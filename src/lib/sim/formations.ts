// Formaciones: definen los slots del XI (línea + label detallado + posición en
// la cancha 0..100). Fuente única para validar el saveXI y armar el XI de los bots.
import type { Position } from '@/db/schema';

export interface FormationSlot {
  /** Id estable del slot, guardado en user_team_slots.positionSlot. */
  id: string;
  /** Línea (para color del badge). */
  line: Position;
  /** Label detallado para mostrar (LD, DFC, MCO, EI…). */
  label: string;
  /** Tokens de posición que acepta este slot. El jugador entra solo si alguna
   *  de SUS posiciones (rawPosition) está acá. Defensa/ataque estrictos por
   *  token; mediocampo flexible entre MC/MD/MI. */
  accepts: string[];
  /** Posición en la cancha: x 0(izq)..100(der), y 0(arco propio)..100(arco rival). */
  x: number;
  y: number;
}

const MIDS = ['MC', 'MD', 'MI'];

export interface Formation {
  name: string;
  size: number;
  /** Cantidad de jugadores por línea. */
  lines: Record<Position, number>;
  slots: FormationSlot[];
}

function lineCounts(slots: FormationSlot[]): Record<Position, number> {
  const c: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const s of slots) c[s.line]++;
  return c;
}

const F_4_3_3_SLOTS: FormationSlot[] = [
  { id: 'GK', line: 'GK', label: 'POR', accepts: ['POR'], x: 50, y: 8 },
  { id: 'LI', line: 'DEF', label: 'LI', accepts: ['LI'], x: 15, y: 28 },
  { id: 'DFC1', line: 'DEF', label: 'DFC', accepts: ['DFC'], x: 38, y: 24 },
  { id: 'DFC2', line: 'DEF', label: 'DFC', accepts: ['DFC'], x: 62, y: 24 },
  { id: 'LD', line: 'DEF', label: 'LD', accepts: ['LD'], x: 85, y: 28 },
  { id: 'MCD', line: 'MID', label: 'MCD', accepts: MIDS, x: 30, y: 50 },
  { id: 'MC', line: 'MID', label: 'MC', accepts: MIDS, x: 50, y: 45 },
  { id: 'MCO', line: 'MID', label: 'MCO', accepts: MIDS, x: 70, y: 50 },
  { id: 'EI', line: 'FWD', label: 'EI', accepts: ['EI'], x: 18, y: 75 },
  { id: 'DC', line: 'FWD', label: 'DC', accepts: ['DC'], x: 50, y: 82 },
  { id: 'ED', line: 'FWD', label: 'ED', accepts: ['ED'], x: 82, y: 75 },
];

const F_3_3_2_SLOTS: FormationSlot[] = [
  { id: 'GK', line: 'GK', label: 'POR', accepts: ['POR'], x: 50, y: 8 },
  { id: 'LI', line: 'DEF', label: 'LI', accepts: ['LI', 'DFC'], x: 25, y: 26 },
  { id: 'DFC2', line: 'DEF', label: 'DFC', accepts: ['DFC'], x: 50, y: 24 },
  { id: 'LD', line: 'DEF', label: 'LD', accepts: ['LD', 'DFC'], x: 75, y: 26 },
  { id: 'MCD', line: 'MID', label: 'MCD', accepts: MIDS, x: 28, y: 52 },
  { id: 'MC', line: 'MID', label: 'MC', accepts: MIDS, x: 50, y: 50 },
  { id: 'MCO', line: 'MID', label: 'MCO', accepts: MIDS, x: 72, y: 52 },
  { id: 'DC1', line: 'FWD', label: 'DC', accepts: ['DC', 'EI', 'ED'], x: 38, y: 80 },
  { id: 'DC2', line: 'FWD', label: 'DC', accepts: ['DC', 'EI', 'ED'], x: 62, y: 80 },
];

const F_2_3_1_SLOTS: FormationSlot[] = [
  { id: 'GK', line: 'GK', label: 'POR', accepts: ['POR'], x: 50, y: 8 },
  { id: 'DFC1', line: 'DEF', label: 'DFC', accepts: ['DFC', 'LI'], x: 35, y: 26 },
  { id: 'DFC2', line: 'DEF', label: 'DFC', accepts: ['DFC', 'LD'], x: 65, y: 26 },
  { id: 'MCD', line: 'MID', label: 'MCD', accepts: MIDS, x: 28, y: 52 },
  { id: 'MC', line: 'MID', label: 'MC', accepts: MIDS, x: 50, y: 50 },
  { id: 'MCO', line: 'MID', label: 'MCO', accepts: MIDS, x: 72, y: 52 },
  { id: 'DC', line: 'FWD', label: 'DC', accepts: ['DC', 'EI', 'ED'], x: 50, y: 82 },
];

export const FORMATIONS: Record<string, Formation> = {
  '4-3-3': { name: '4-3-3', size: 11, lines: lineCounts(F_4_3_3_SLOTS), slots: F_4_3_3_SLOTS },
  '3-3-2': { name: '3-3-2', size: 9, lines: lineCounts(F_3_3_2_SLOTS), slots: F_3_3_2_SLOTS },
  '2-3-1': { name: '2-3-1', size: 7, lines: lineCounts(F_2_3_1_SLOTS), slots: F_2_3_1_SLOTS },
};

/** Formación según el tamaño de equipo configurado. */
export function formationForSize(size: number): Formation {
  if (size <= 7) return FORMATIONS['2-3-1'];
  if (size <= 9) return FORMATIONS['3-3-2'];
  return FORMATIONS['4-3-3'];
}

export function getFormation(name: string): Formation {
  return FORMATIONS[name] ?? FORMATIONS['4-3-3'];
}
