// Tiempos de la presentación.
//
// Recap (grupos + octavos): reloj LOCAL por usuario (arranca al montar la
// pantalla), así cada uno lo ve desde el primer partido. Cada usuario ve su
// propio grupo, no hace falta sincronizar.
//
// Eliminatorias (cuartos/semis/final): las arranca el HOST. Reloj compartido
// (rooms.playbackStartedAt) → todos sincronizados. Cada usuario ve SU partido,
// que corre en simultáneo con los demás. 15s por partido.

export const SEG_GROUPS_MS = 14_000; // recap de TU grupo (partido x partido)
export const SEG_R16_MS = 10_000; // recap de octavos
export const ROUND_PLAY_MS = 15_000; // duración de un partido de eliminatoria
export const EPIC_MS_PER_MIN = ROUND_PLAY_MS / 90; // ~166ms/min → 90' en 15s

export type RecapSegment =
  | { kind: 'groups'; start: number; end: number }
  | { kind: 'r16'; start: number; end: number }
  | { kind: 'done'; start: number; end: number };

export function buildRecapTimeline(): RecapSegment[] {
  return [
    { kind: 'groups', start: 0, end: SEG_GROUPS_MS },
    { kind: 'r16', start: SEG_GROUPS_MS, end: SEG_GROUPS_MS + SEG_R16_MS },
    { kind: 'done', start: SEG_GROUPS_MS + SEG_R16_MS, end: Number.POSITIVE_INFINITY },
  ];
}

export function currentRecapSegment(elapsedMs: number): RecapSegment {
  const segs = buildRecapTimeline();
  return (
    segs.find((s) => elapsedMs >= s.start && elapsedMs < s.end) ??
    segs[segs.length - 1]
  );
}

export const KNOCKOUT_ROUNDS = ['QF', 'SF', 'final'] as const;
export type KnockoutRound = (typeof KNOCKOUT_ROUNDS)[number];

export const NEXT_ROUND: Record<string, KnockoutRound | 'results'> = {
  QF: 'SF',
  SF: 'final',
  final: 'results',
};

export const ROUND_TITLE: Record<string, string> = {
  QF: 'CUARTOS DE FINAL',
  SF: 'SEMIFINALES',
  final: 'LA FINAL',
};
