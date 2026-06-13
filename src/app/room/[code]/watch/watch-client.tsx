'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import { advanceStage, getWatchSnapshot } from '@/app/_actions/playback';
import { useRoomChannel } from '@/hooks/use-room-channel';
import { positionColorVar } from '@/lib/colors';
import {
  currentRecapSegment,
  EPIC_MS_PER_MIN,
  NEXT_ROUND,
  ROUND_PLAY_MS,
  ROUND_TITLE,
} from '@/lib/presentation';
import type {
  BracketSlotView,
  MatchView,
  MyGroupView,
  PresentationData,
  TeamView,
  XIPlayer,
} from '@/lib/tournament-read';
import type { MatchEvent, Position } from '@/db/schema';
import { cn } from '@/lib/utils';

import type { WatchData } from './page';

function eventIcon(t: MatchEvent['type']): string {
  return t === 'goal' ? '⚽' : t === 'save' ? '✋' : t === 'yellow' ? '🟨' : t === 'chance' ? '↗' : t === 'fulltime' ? '⏹' : '•';
}

/** Reloj local desde el montaje (para el recap, sin sync). */
function useLocalClock(intervalMs = 200) {
  const mountRef = useRef<number | null>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    mountRef.current = Date.now();
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now !== null && mountRef.current !== null ? now - mountRef.current : 0;
}

export function WatchClient({
  code,
  roomId,
  myUserId,
  isHost,
  data,
}: {
  code: string;
  roomId: string;
  myUserId: string;
  isHost: boolean;
  data: WatchData;
}) {
  const router = useRouter();

  const onChange = useCallback(async () => {
    const r = await getWatchSnapshot({ code });
    if (!r.ok) return;
    if (r.data.state === 'results') router.push(`/room/${code}/results`);
    else if (r.data.state === 'draft') router.push(`/room/${code}/draft`);
    else router.refresh(); // cambió la ronda → recargar data del server
  }, [code, router]);

  useRoomChannel({
    roomId,
    tables: [{ table: 'rooms', column: 'id' }],
    onChange,
    presenceUserId: myUserId,
  });

  const step = data.mode === 'knockout' ? 3 : 3;

  return (
    <>
      <Navbar step={step} code={code} live />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-5">
        {data.mode === 'recap' ? (
          <RecapView code={code} isHost={isHost} presentation={data.presentation} />
        ) : (
          <KnockoutView code={code} isHost={isHost} data={data} />
        )}
      </main>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════
// RECAP (grupos + octavos) · reloj local
// ════════════════════════════════════════════════════════════════════
function RecapView({
  code,
  isHost,
  presentation,
}: {
  code: string;
  isHost: boolean;
  presentation: PresentationData;
}) {
  const router = useRouter();
  const [pending, startTx] = useTransition();
  const elapsed = useLocalClock(200);
  const seg = currentRecapSegment(elapsed);
  const segProgress = seg.end === Number.POSITIVE_INFINITY ? 1 : (elapsed - seg.start) / (seg.end - seg.start);

  function startQF() {
    startTx(async () => {
      const r = await advanceStage({ code, stage: 'QF' });
      if (!r.ok) toast.error(r.error);
      else router.refresh();
    });
  }

  if (seg.kind === 'groups') {
    return (
      <>
        <Header kicker="SIMULACIÓN RÁPIDA" title="FASE DE GRUPOS" />
        <GroupQuick group={presentation.myGroup} progress={segProgress} />
      </>
    );
  }
  if (seg.kind === 'r16') {
    return (
      <>
        <Header kicker="SIMULACIÓN RÁPIDA" title="OCTAVOS DE FINAL" />
        <R16Quick r16={presentation.r16} progress={segProgress} />
      </>
    );
  }
  // done → esperando al host
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
      <Header kicker="FASE DE GRUPOS Y OCTAVOS COMPLETA" title="A LOS CUARTOS" />
      <p className="text-muted-foreground max-w-md font-mono text-sm">
        Quedaron 8 equipos. {isHost ? 'Cuando todos estén listos, arrancá los cuartos.' : 'Esperando a que el host arranque los cuartos…'}
      </p>
      {isHost ? (
        <Button onClick={startQF} disabled={pending} className="font-mono">
          {pending ? 'ARRANCANDO…' : 'ARRANCAR CUARTOS →'}
        </Button>
      ) : (
        <span className="mnd-label animate-pulse">ESPERANDO AL HOST…</span>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════
// ELIMINATORIAS · reloj del server (ronda), todos sincronizados
// ════════════════════════════════════════════════════════════════════
function KnockoutView({
  code,
  isHost,
  data,
}: {
  code: string;
  isHost: boolean;
  data: Extract<WatchData, { mode: 'knockout' }>;
}) {
  const router = useRouter();
  const [pending, startTx] = useTransition();
  const mountRef = useRef<number | null>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    mountRef.current = Date.now();
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 150);
    return () => clearInterval(t);
  }, []);
  const elapsed = Math.max(
    0,
    now !== null && mountRef.current !== null
      ? data.roundElapsedMs + (now - mountRef.current)
      : data.roundElapsedMs,
  );
  const playing = elapsed < ROUND_PLAY_MS + 1800;
  const simMinute = Math.min(120, Math.floor(elapsed / EPIC_MS_PER_MIN));
  const next = NEXT_ROUND[data.round];

  function startNext() {
    startTx(async () => {
      const r = await advanceStage({ code, stage: next });
      if (!r.ok) toast.error(r.error);
      else if (next === 'results') router.push(`/room/${code}/results`);
      else router.refresh();
    });
  }

  if (playing) {
    return (
      <>
        <Header
          kicker={data.spectating ? 'EN VIVO · MIRANDO' : 'EN VIVO · TU PARTIDO'}
          title={ROUND_TITLE[data.round] ?? data.round}
        />
        {data.myMatch ? (
          <EpicMatch match={data.myMatch} simMinute={simMinute} />
        ) : (
          <RoundPanel roundSlots={data.roundSlots} reveal={false} />
        )}
      </>
    );
  }

  // Resultados de la ronda → quiénes pasaron
  return (
    <>
      <Header kicker={`${ROUND_TITLE[data.round]} · RESULTADOS`} title="QUIÉNES PASARON" />
      <RoundPanel roundSlots={data.roundSlots} reveal />
      <div className="text-center">
        {isHost ? (
          <Button onClick={startNext} disabled={pending} className="font-mono">
            {pending
              ? '…'
              : next === 'results'
                ? 'VER RESULTADOS →'
                : next === 'final'
                  ? 'ARRANCAR LA FINAL →'
                  : 'ARRANCAR SEMIFINALES →'}
          </Button>
        ) : (
          <span className="mnd-label animate-pulse">ESPERANDO AL HOST…</span>
        )}
      </div>
    </>
  );
}

function Header({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div className="text-center">
      <p className="mnd-label">{kicker}</p>
      <h1 className="mnd-title mnd-glow text-4xl">{title}</h1>
    </div>
  );
}

// ── Panel de la ronda (cruces) ──
function RoundPanel({ roundSlots, reveal }: { roundSlots: BracketSlotView[]; reveal: boolean }) {
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-3 sm:grid-cols-2">
      {roundSlots.map((s) => (
        <div key={s.id} className="mnd-pop border-border/50 bg-card/40 overflow-hidden rounded-xl border">
          <CrossRow team={s.teamA} score={reveal ? s.scoreA : null} winner={reveal && s.winnerTeamId === s.teamA?.id} />
          <div className="border-border/20 border-t" />
          <CrossRow team={s.teamB} score={reveal ? s.scoreB : null} winner={reveal && s.winnerTeamId === s.teamB?.id} />
        </div>
      ))}
    </div>
  );
}

function CrossRow({ team, score, winner }: { team: TeamView | null; score: number | null; winner: boolean }) {
  return (
    <div className={cn('flex items-center gap-2 px-3 py-2.5 text-sm', winner ? 'text-primary font-bold' : 'text-muted-foreground')}>
      <span>{team?.flag ?? '·'}</span>
      <span className="flex-1 truncate">{team?.name ?? '—'}</span>
      <span className="font-display tabular-nums">{score ?? '–'}</span>
    </div>
  );
}

// ── Sim rápida de grupo: partido por partido ──
function GroupQuick({ group, progress }: { group: MyGroupView | null; progress: number }) {
  if (!group) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="mnd-label">Esperando los octavos…</p>
      </div>
    );
  }
  const n = group.matches.length;
  const matchPhase = progress < 0.72;
  const idx = Math.min(n - 1, Math.max(0, Math.floor((progress / 0.72) * n)));

  if (matchPhase) {
    const m = group.matches[idx];
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-7">
        <p className="mnd-label">GRUPO {group.label} · TU GRUPO · PARTIDO {idx + 1}/{n}</p>
        <div key={idx} className="mnd-pop border-border/60 bg-card/40 mnd-scanlines grid w-full max-w-3xl grid-cols-[1fr_auto_1fr] items-center gap-6 rounded-2xl border p-8">
          <TeamSide team={m.teamA} align="right" />
          <div className="text-center">
            <p key={`s${idx}`} className="mnd-score-in font-display text-6xl font-black tabular-nums">
              <span className={m.scoreA >= m.scoreB ? 'text-primary' : 'text-muted-foreground'}>{m.scoreA}</span>
              <span className="text-muted-foreground mx-2">:</span>
              <span className={m.scoreB >= m.scoreA ? 'text-primary' : 'text-muted-foreground'}>{m.scoreB}</span>
            </p>
            <p className="mnd-label mt-2">FINAL</p>
          </div>
          <TeamSide team={m.teamB} align="left" />
        </div>
        <div className="flex gap-2">
          {group.matches.map((_, i) => (
            <span key={i} className={cn('size-2.5 rounded-full transition-colors', i < idx ? 'bg-primary/50' : i === idx ? 'bg-primary' : 'bg-muted-foreground/30')} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mnd-pop mx-auto flex w-full max-w-xl flex-1 flex-col justify-center">
      <section className="border-border/60 bg-card/40 rounded-xl border p-6">
        <p className="mnd-label mb-4">GRUPO {group.label} · TABLA FINAL</p>
        <table className="w-full">
          <tbody>
            {group.standings.map((r) => (
              <tr key={r.teamId} className={cn('border-border/20 border-b last:border-0', (r.rank ?? 9) <= 2 ? 'text-primary' : 'text-muted-foreground')}>
                <td className="py-2 pr-3 font-mono text-lg">{r.rank}</td>
                <td className="py-2 text-lg">{r.flag}</td>
                <td className="max-w-0 truncate py-2 pr-3 font-semibold">{r.name}</td>
                <td className="py-2 text-right font-display font-black tabular-nums">{r.points}</td>
                <td className="text-muted-foreground py-2 pl-3 text-right font-mono text-sm tabular-nums">{r.goalsFor}:{r.goalsAgainst}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mnd-label mt-4 text-primary">Los 2 primeros pasan a octavos →</p>
      </section>
    </div>
  );
}

function TeamSide({ team, align }: { team: TeamView; align: 'left' | 'right' }) {
  return (
    <div className={cn('flex items-center gap-3', align === 'right' ? 'flex-row-reverse text-right' : 'text-left')}>
      <span className="text-4xl">{team.flag ?? '🏳️'}</span>
      <p className="mnd-title text-2xl leading-none">{team.name}</p>
    </div>
  );
}

// ── Sim rápida de octavos ──
function R16Quick({ r16, progress }: { r16: BracketSlotView[]; progress: number }) {
  const reveal = Math.min(r16.length, Math.floor((progress / 0.9) * r16.length) + 1);
  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="grid gap-3 sm:grid-cols-2">
        {r16.slice(0, reveal).map((b) => (
          <div key={b.id} className="mnd-pop border-border/50 bg-card/40 overflow-hidden rounded-xl border">
            <CrossRow team={b.teamA} score={b.scoreA} winner={b.winnerTeamId === b.teamA?.id} />
            <div className="border-border/20 border-t" />
            <CrossRow team={b.teamB} score={b.scoreB} winner={b.winnerTeamId === b.teamB?.id} />
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Partido épico ──
function EpicMatch({ match, simMinute }: { match: MatchView; simMinute: number }) {
  const visible = match.events.filter((e) => e.minute <= simMinute);
  const liveA = visible.filter((e) => e.type === 'goal' && e.team === 'a').length;
  const liveB = visible.filter((e) => e.type === 'goal' && e.team === 'b').length;
  const maxMin = Math.max(90, ...match.events.map((e) => e.minute));
  const finished = simMinute >= maxMin;

  return (
    <>
      <section className="border-border/60 bg-card/40 rounded-xl border p-4">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <TeamHead view={match.teamA} align="left" />
          <div className="text-center">
            <p className="mnd-label text-destructive">{finished ? 'FINAL' : `${Math.min(simMinute, 90)}'`}</p>
            <p className="font-display text-4xl font-black tabular-nums">
              <span className="text-primary">{liveA}</span>
              <span className="text-muted-foreground mx-2">:</span>
              <span className="text-amber">{liveB}</span>
            </p>
          </div>
          <TeamHead view={match.teamB} align="right" />
        </div>
        {match.stats && (
          <div className="mt-3">
            <div className="mnd-label mb-1 flex justify-between">
              <span className="text-primary">{match.stats.a.possession}%</span>
              <span>POSESIÓN</span>
              <span className="text-amber">{match.stats.b.possession}%</span>
            </div>
            <div className="bg-amber/40 h-1.5 overflow-hidden rounded-full">
              <div className="bg-primary h-full" style={{ width: `${match.stats.a.possession}%` }} />
            </div>
          </div>
        )}
        <div className="relative mt-4 h-4">
          <div className="bg-muted/40 absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded" />
          <div className="bg-primary/40 absolute left-0 top-1/2 h-0.5 -translate-y-1/2 rounded" style={{ width: `${Math.min(100, (Math.min(simMinute, 90) / 90) * 100)}%` }} />
          {match.events.filter((e) => e.type === 'goal' && e.minute <= simMinute).map((e, i) => (
            <span key={i} className={cn('mnd-score-in absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full', e.team === 'a' ? 'bg-primary' : 'bg-amber')} style={{ left: `${Math.min(100, (e.minute / 90) * 100)}%` }} />
          ))}
          {!finished && (
            <span className="bg-foreground absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${Math.min(100, (Math.min(simMinute, 90) / 90) * 100)}%` }} />
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr_1fr]">
        <Lineup title={match.teamA.name} xi={match.xiA} />
        <section className="border-border/60 bg-card/40 rounded-xl border p-4">
          <p className="mnd-label mb-3">MINUTO A MINUTO</p>
          <ul className="flex max-h-[52vh] flex-col gap-1 overflow-y-auto">
            {[...visible].reverse().map((e, i) => (
              <li key={i} className={cn('flex items-start gap-2 rounded px-2 py-1.5 font-mono text-xs', e.type === 'goal' && 'bg-primary/5')}>
                <span className="text-muted-foreground w-7 shrink-0 text-right">{Math.min(e.minute, 90)}&apos;</span>
                <span className="shrink-0">{eventIcon(e.type)}</span>
                <span className={cn(e.type === 'goal' ? (e.team === 'a' ? 'text-primary font-semibold' : 'text-amber font-semibold') : 'text-muted-foreground')}>{e.note ?? e.type}</span>
              </li>
            ))}
          </ul>
        </section>
        <Lineup title={match.teamB.name} xi={match.xiB} />
      </div>
    </>
  );
}

function TeamHead({ view, align }: { view: TeamView; align: 'left' | 'right' }) {
  return (
    <div className={cn('flex items-center gap-2', align === 'right' ? 'flex-row-reverse text-right' : 'text-left')}>
      <span className="text-2xl">{view.flag ?? '🏳️'}</span>
      <div>
        <p className="mnd-title text-xl leading-tight">{view.name}</p>
        {view.isBot && <p className="mnd-label">BOT</p>}
      </div>
    </div>
  );
}

function Lineup({ title, xi }: { title: string; xi: XIPlayer[] }) {
  return (
    <section className="border-border/60 bg-card/40 rounded-xl border p-4">
      <p className="mnd-label mb-3 truncate">{title}</p>
      <ul className="flex flex-col gap-1">
        {xi.map((p) => (
          <li key={p.positionSlot} className="flex items-center gap-2 py-1">
            <span className="w-9 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[10px] font-bold" style={{ color: positionColorVar(p.position as Position), backgroundColor: `color-mix(in oklch, ${positionColorVar(p.position as Position)} 18%, transparent)` }}>
              {p.positionSlot.replace(/[0-9]/g, '')}
            </span>
            <span className="flex-1 truncate text-sm font-semibold">{p.name}</span>
            <span className="text-muted-foreground font-mono text-[10px]">{p.sourceCode} &apos;{String(p.sourceYear).slice(2)}</span>
            <span className="w-7 text-right font-display text-sm font-black">{p.rating}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
