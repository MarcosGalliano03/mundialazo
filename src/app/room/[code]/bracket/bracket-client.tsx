'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import { advancePlayback, goToResults } from '@/app/_actions/playback';
import type {
  BracketSlotView,
  BracketView,
  TeamView,
} from '@/lib/tournament-read';
import { cn } from '@/lib/utils';

const ROUND_ORDER = ['R16', 'QF', 'SF', 'final'] as const;
const ROUND_TITLE: Record<string, string> = {
  R16: 'OCTAVOS',
  QF: 'CUARTOS',
  SF: 'SEMIFINAL',
  final: 'FINAL',
};

export function BracketClient({
  code,
  isHost,
  view,
  teamCount,
}: {
  code: string;
  isHost: boolean;
  view: BracketView;
  teamCount: number;
}) {
  const router = useRouter();
  const [, startTx] = useTransition();

  const byRound = (r: string) =>
    view.bracket.filter((b) => b.round === r).sort((a, b) => a.slotIndex - b.slotIndex);
  const final = byRound('final')[0];
  const champion =
    final?.winnerTeamId === final?.teamA?.id ? final?.teamA : final?.teamB;

  function watchMatch(order: number | null) {
    if (order == null) return;
    if (isHost) {
      startTx(async () => {
        await advancePlayback({ code, matchOrder: order });
        router.push(`/room/${code}/watch`);
      });
    } else {
      router.push(`/room/${code}/watch`);
    }
  }

  return (
    <>
      <Navbar step={4} code={code} />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mnd-label">FASE DE ENFRENTAMIENTOS · ELIMINATORIA</p>
            <h1 className="mnd-title text-5xl">EL CUADRO</h1>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => router.push(`/room/${code}/watch`)}
              className="font-mono"
            >
              ← VER PARTIDO
            </Button>
            {isHost && (
              <Button
                onClick={() => startTx(() => goToResults({ code }).then(() => router.push(`/room/${code}/results`)))}
                className="font-mono"
              >
                RESULTADOS →
              </Button>
            )}
          </div>
        </div>

        {/* Grupos */}
        <section className="border-border/60 bg-card/40 rounded-xl border p-4">
          <p className="mnd-label mb-3">FASE DE GRUPOS · {teamCount} EQUIPOS</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {view.groups.map((g) => (
              <div key={g.label} className="border-border/40 rounded-lg border p-2">
                <p className="mnd-label mb-1">GRUPO {g.label}</p>
                <table className="w-full text-xs">
                  <tbody>
                    {g.rows.map((row) => (
                      <tr
                        key={row.teamId}
                        className={cn(
                          'border-border/20 border-b last:border-0',
                          (row.rank ?? 9) <= 2 ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        <td className="py-1 pr-1 text-right font-mono">{row.rank}</td>
                        <td className="py-1">{row.flag ?? '·'}</td>
                        <td className="max-w-0 truncate py-1 pr-1 font-semibold">
                          {row.name}
                        </td>
                        <td className="py-1 text-right font-mono tabular-nums">
                          {row.points}
                        </td>
                        <td className="text-muted-foreground py-1 pl-2 text-right font-mono tabular-nums">
                          {row.goalsFor}:{row.goalsAgainst}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>

        {/* Bracket */}
        <section className="border-border/60 bg-card/40 overflow-x-auto rounded-xl border p-4">
          <div className="flex min-w-[760px] gap-4">
            {ROUND_ORDER.map((r) => (
              <div key={r} className="flex flex-1 flex-col justify-around gap-3">
                <p className="mnd-label">{ROUND_TITLE[r]}</p>
                {byRound(r).map((slot) => (
                  <BracketCard key={slot.id} slot={slot} onWatch={() => watchMatch(slot.matchOrder)} />
                ))}
              </div>
            ))}
            {/* Campeón */}
            <div className="flex flex-col justify-center">
              <p className="mnd-label">CAMPEÓN</p>
              <div className="border-primary/40 bg-primary/5 mt-3 rounded-lg border p-4 text-center">
                <div className="text-3xl">{champion?.flag ?? '🏆'}</div>
                <p className="mnd-title mnd-glow mt-1 text-lg">
                  {champion?.name ?? '—'}
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}

function BracketCard({
  slot,
  onWatch,
}: {
  slot: BracketSlotView;
  onWatch: () => void;
}) {
  return (
    <button
      onClick={onWatch}
      className="border-border/40 hover:border-primary/40 block rounded-lg border text-left transition-colors"
    >
      <Row team={slot.teamA} score={slot.scoreA} winner={slot.winnerTeamId === slot.teamA?.id} />
      <div className="border-border/20 border-t" />
      <Row team={slot.teamB} score={slot.scoreB} winner={slot.winnerTeamId === slot.teamB?.id} />
    </button>
  );
}

function Row({
  team,
  score,
  winner,
}: {
  team: TeamView | null;
  score: number | null;
  winner: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 px-2 py-1.5 text-xs',
        winner ? 'text-primary font-bold' : 'text-muted-foreground',
      )}
    >
      <span>{team?.flag ?? '·'}</span>
      <span className="flex-1 truncate">{team?.name ?? '—'}</span>
      <span className="font-display tabular-nums">{score ?? ''}</span>
    </div>
  );
}
