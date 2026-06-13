// Motor de simulación de un partido: puro y determinístico por seed.
// Stat-based con sorpresas: la fuerza sesga las chances, pero la conversión es
// una logística de la diferencia de rating con piso > 0 (un 94 no le gana
// siempre a un 91, pero sí mucho más seguido a un 85).
import type { MatchEvent, MatchSideStats, Position } from '@/db/schema';
import { rngFromString } from '@/lib/sim/rng';
import type { SimInput, SimPlayer, SimResult, SimTeam } from '@/lib/sim/types';

const CHANCE_PER_MIN = 0.13;
const FOUL_PER_MIN = 0.05;
const YELLOW_ON_FOUL = 0.2;
const ASSIST_PROB = 0.75;

function lineAvg(xi: SimPlayer[], line: Position): number {
  const xs = xi.filter((p) => p.position === line);
  if (xs.length === 0) return 60;
  return xs.reduce((s, p) => s + p.rating, 0) / xs.length;
}

function teamMetrics(t: SimTeam) {
  const def = lineAvg(t.xi, 'DEF');
  const mid = lineAvg(t.xi, 'MID');
  const fwd = lineAvg(t.xi, 'FWD');
  const gk = lineAvg(t.xi, 'GK');
  const chem = t.chemistry / 100;
  const attack = (0.55 * fwd + 0.3 * mid + 0.15 * def) * chem;
  const defense = 0.55 * def + 0.3 * mid + 0.15 * fwd;
  const overall =
    (t.xi.reduce((s, p) => s + p.rating, 0) / Math.max(1, t.xi.length)) * chem;
  return { attack, defense, gk, overall };
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

function logistic(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** Pick ponderado por línea y rating. */
function weightedPick(
  rng: () => number,
  xi: SimPlayer[],
  weightOf: (p: SimPlayer) => number,
  exclude?: string,
): SimPlayer {
  const pool = xi.filter((p) => p.id !== exclude && weightOf(p) > 0);
  const total = pool.reduce((s, p) => s + weightOf(p), 0);
  let r = rng() * total;
  for (const p of pool) {
    r -= weightOf(p);
    if (r <= 0) return p;
  }
  return pool[pool.length - 1] ?? xi[0];
}

const attackerWeight = (p: SimPlayer) =>
  p.position === 'FWD'
    ? 3 * p.rating
    : p.position === 'MID'
      ? 1.5 * p.rating
      : p.position === 'DEF'
        ? 0.4 * p.rating
        : 0;

const assistWeight = (p: SimPlayer) =>
  p.position === 'MID'
    ? 3 * p.rating
    : p.position === 'FWD'
      ? 2 * p.rating
      : p.position === 'DEF'
        ? 0.6 * p.rating
        : 0;

const GOAL_VERBS = [
  'la clava al ángulo',
  'define cruzado',
  'de cabeza tras el córner',
  'la empuja en el área',
  'fusila al arquero',
  'de zurda, imparable',
  'tras una gran jugada',
  'de penal, con frialdad',
];
const SAVE_VERBS = [
  'manotea el remate',
  'tapa el mano a mano',
  'vuela y la saca al córner',
  'achica y ahoga el grito de gol',
];

function pick<T>(rng: () => number, arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

export function simulateMatch(input: SimInput): SimResult {
  const rng = rngFromString(input.seed);
  const A = teamMetrics(input.teamA);
  const B = teamMetrics(input.teamB);
  const metrics = { a: A, b: B };
  const teams = { a: input.teamA, b: input.teamB };

  let possA = A.overall / (A.overall + B.overall);
  possA = clamp(possA + (rng() - 0.5) * 0.1, 0.3, 0.7);

  const events: MatchEvent[] = [{ minute: 0, type: 'kickoff', team: 'a' }];
  const score = { a: 0, b: 0 };
  const stats: { a: MatchSideStats; b: MatchSideStats } = {
    a: { shots: 0, onTarget: 0, fouls: 0, possession: 0 },
    b: { shots: 0, onTarget: 0, fouls: 0, possession: 0 },
  };
  let possTicksA = 0;

  for (let m = 1; m <= 90; m++) {
    if (rng() < possA) possTicksA++;

    if (rng() < CHANCE_PER_MIN) {
      const side: 'a' | 'b' = rng() < possA ? 'a' : 'b';
      const other: 'a' | 'b' = side === 'a' ? 'b' : 'a';
      const diff =
        metrics[side].attack - (0.65 * metrics[other].defense + 0.35 * metrics[other].gk);

      stats[side].shots++;
      const scorer = weightedPick(rng, teams[side].xi, attackerWeight);
      const pOnTarget = clamp(0.42 + diff / 60, 0.25, 0.82);

      if (rng() < pOnTarget) {
        stats[side].onTarget++;
        // Logística de la diferencia de rating, con piso > 0 (permite sorpresas)
        // y dividido por 9 para comprimir las goleadas.
        const pScore = logistic((diff - 6) / 9);
        if (rng() < pScore) {
          score[side]++;
          let note = `${scorer.name} ${pick(rng, GOAL_VERBS)}`;
          let assistId: string | undefined;
          if (rng() < ASSIST_PROB) {
            const assister = weightedPick(rng, teams[side].xi, assistWeight, scorer.id);
            assistId = assister.id;
            note += ` · asist. ${assister.name}`;
          }
          events.push({ minute: m, type: 'goal', team: side, playerId: scorer.id, note });
          if (assistId)
            events.push({ minute: m, type: 'assist', team: side, playerId: assistId });
        } else {
          const gk = teams[other].xi.find((p) => p.position === 'GK');
          events.push({
            minute: m,
            type: 'save',
            team: other,
            playerId: gk?.id,
            note: `${gk?.name ?? 'El arquero'} ${pick(rng, SAVE_VERBS)}`,
          });
        }
      } else {
        events.push({
          minute: m,
          type: 'chance',
          team: side,
          playerId: scorer.id,
          note: `${scorer.name} prueba pero se va desviada`,
        });
      }
    }

    if (rng() < FOUL_PER_MIN) {
      const fs: 'a' | 'b' = rng() < 0.5 ? 'a' : 'b';
      stats[fs].fouls++;
      if (rng() < YELLOW_ON_FOUL) {
        const offender = weightedPick(
          rng,
          teams[fs].xi,
          (p) => (p.position === 'DEF' ? 3 : p.position === 'MID' ? 2 : 1),
        );
        events.push({
          minute: m,
          type: 'yellow',
          team: fs,
          playerId: offender.id,
          note: `Amarilla a ${offender.name}`,
        });
      }
    }
  }

  // Desempate en eliminatorias: gol en el alargue (105') por moneda ponderada.
  let decidedOnPenalties = false;
  if (!input.allowDraw && score.a === score.b) {
    decidedOnPenalties = true;
    const winSide: 'a' | 'b' =
      rng() < A.overall / (A.overall + B.overall) ? 'a' : 'b';
    const scorer = weightedPick(rng, teams[winSide].xi, attackerWeight);
    score[winSide]++;
    events.push({
      minute: 105,
      type: 'goal',
      team: winSide,
      playerId: scorer.id,
      note: `${scorer.name} la mete en el alargue y lo define`,
    });
  }

  events.push({ minute: 90, type: 'fulltime', team: 'a' });
  events.sort((a, b) => a.minute - b.minute);

  stats.a.possession = Math.round((possTicksA / 90) * 100);
  stats.b.possession = 100 - stats.a.possession;

  const winner: 'a' | 'b' | null =
    score.a > score.b ? 'a' : score.b > score.a ? 'b' : null;

  return {
    events,
    scoreA: score.a,
    scoreB: score.b,
    stats: { a: stats.a, b: stats.b },
    winner,
    decidedOnPenalties,
  };
}
