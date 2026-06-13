import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import { positionColorVar } from '@/lib/colors';
import { getUserId } from '@/lib/auth';
import { loadRoom } from '@/lib/rooms';
import { getAwardsView, getXI } from '@/lib/tournament-read';
import type { Position } from '@/db/schema';

export default async function ResultsPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const userId = await getUserId();
  if (!userId) notFound();
  const loaded = await loadRoom(code, userId);
  if (!loaded) notFound();
  const { room, me } = loaded;
  if (!me) redirect(`/room/${code}`);
  if (room.state === 'lobby' || room.state === 'draft') redirect(`/room/${code}`);
  if (!room.awards) redirect(`/room/${code}/bracket`);

  const awards = await getAwardsView(room.awards);
  const championXI = awards.champion ? await getXI(awards.champion.id) : [];

  return (
    <>
      <Navbar step={5} code={code} />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-6">
        {/* Campeón */}
        <section className="border-border/60 bg-card/40 mnd-scanlines rounded-xl border p-8 text-center">
          <p className="mnd-label">CAMPEÓN DEL TORNEO</p>
          <div className="my-3 text-5xl">{awards.champion?.flag ?? '🏆'}</div>
          <h1 className="mnd-title mnd-glow text-6xl">{awards.champion?.name ?? '—'}</h1>
          <p className="text-muted-foreground mt-3 font-mono text-sm">
            invicto · química 1.10x
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Link href={`/room/${code}/bracket`}>
              <Button variant="outline" className="font-mono">
                ← EL CUADRO
              </Button>
            </Link>
            <Link href="/">
              <Button className="font-mono">↺ NUEVA PARTIDA</Button>
            </Link>
          </div>
        </section>

        {/* Premios */}
        <div className="grid gap-4 sm:grid-cols-2">
          <AwardCard label="MVP DEL TORNEO" title={awards.mvp?.name ?? '—'}>
            {awards.mvp?.goals}g · {awards.mvp?.assists}a · {awards.mvp?.team?.name}
          </AwardCard>
          <AwardCard label="BOTÍN DE ORO" title={awards.botin?.name ?? '—'}>
            {awards.botin?.goals} goles · {awards.botin?.team?.name}
          </AwardCard>
          <AwardCard
            label="MOMENTO DEL TORNEO"
            title={awards.momento?.note ?? 'Sin momentos destacados'}
          >
            {awards.momento ? `minuto ${awards.momento.minute}` : ''}
          </AwardCard>
          <AwardCard
            label="EQUIPO DECEPCIÓN"
            title={awards.decepcion?.team?.name ?? '—'}
          >
            {awards.decepcion
              ? `OVR ${awards.decepcion.teamRating} · afuera en ${
                  awards.decepcion.round === 'group' ? 'fase de grupos' : 'octavos'
                }`
              : ''}
          </AwardCard>
        </div>

        {/* Totales */}
        <div className="grid grid-cols-2 gap-4">
          <Stat n={awards.totals.matchesPlayed} label="PARTIDOS JUGADOS" />
          <Stat n={awards.totals.totalGoals} label="GOLES TOTALES" />
        </div>

        {/* XI campeón */}
        {championXI.length > 0 && (
          <section className="border-border/60 bg-card/40 rounded-xl border p-4">
            <p className="mnd-label mb-3">XI CAMPEÓN · {awards.champion?.name}</p>
            <ul className="grid gap-1 sm:grid-cols-2">
              {championXI.map((p) => (
                <li key={p.positionSlot} className="flex items-center gap-2 py-1">
                  <span
                    className="w-9 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[10px] font-bold"
                    style={{
                      color: positionColorVar(p.position as Position),
                      backgroundColor: `color-mix(in oklch, ${positionColorVar(p.position as Position)} 18%, transparent)`,
                    }}
                  >
                    {p.positionSlot.replace(/[0-9]/g, '')}
                  </span>
                  <span className="flex-1 truncate text-sm font-semibold">{p.name}</span>
                  <span className="text-muted-foreground font-mono text-[10px]">
                    {p.sourceCode} &apos;{String(p.sourceYear).slice(2)}
                  </span>
                  <span className="w-7 text-right font-display text-sm font-black">
                    {p.rating}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}

function AwardCard({
  label,
  title,
  children,
}: {
  label: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-border/60 bg-card/40 rounded-xl border p-4">
      <p className="mnd-label mb-1">{label}</p>
      <p className="mnd-title text-2xl">{title}</p>
      <p className="text-muted-foreground mt-1 font-mono text-xs">{children}</p>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="border-border/60 bg-card/40 rounded-xl border p-6 text-center">
      <p className="mnd-glow font-display text-4xl font-black">{n}</p>
      <p className="mnd-label mt-1">{label}</p>
    </div>
  );
}
