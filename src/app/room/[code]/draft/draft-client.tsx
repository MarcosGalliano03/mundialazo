'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  confirmXI,
  pickPlayer,
  removeSlot,
  rollSquad,
} from '@/app/_actions/draft';
import { getLobby } from '@/app/_actions/rooms';
import { startTournament } from '@/app/_actions/tournament';
import { useRoomChannel } from '@/hooks/use-room-channel';
import { positionColorVar } from '@/lib/colors';
import { canFillSlot } from '@/lib/positions';
import type {
  DraftState,
  PlacedSlot,
  RolledSquad,
  SquadEdition,
} from '@/lib/draft-types';
import { getFormation, type FormationSlot } from '@/lib/sim/formations';
import { cn } from '@/lib/utils';
import type { Position } from '@/db/schema';

// Selecciones que flickean en la animación de tirada (solo visual).
const REEL = [
  { flag: '🇧🇷', name: 'Brasil' },
  { flag: '🇦🇷', name: 'Argentina' },
  { flag: '🇮🇹', name: 'Itália' },
  { flag: '🇩🇪', name: 'Alemanha' },
  { flag: '🇫🇷', name: 'França' },
  { flag: '🇳🇱', name: 'Holanda' },
  { flag: '🇪🇸', name: 'Espanha' },
  { flag: '🇵🇹', name: 'Portugal' },
  { flag: '🇺🇾', name: 'Uruguai' },
  { flag: '🏴', name: 'Inglaterra' },
  { flag: '🇧🇪', name: 'Bélgica' },
  { flag: '🇭🇷', name: 'Croácia' },
  { flag: '🇲🇽', name: 'México' },
  { flag: '🇨🇴', name: 'Colômbia' },
  { flag: '🇷🇸', name: 'Sérvia' },
];

function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${Math.max(0, s % 60).toString().padStart(2, '0')}`;
}

function PosBadge({ line, label }: { line: Position; label: string }) {
  return (
    <span
      className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
      style={{
        color: positionColorVar(line),
        backgroundColor: `color-mix(in oklch, ${positionColorVar(line)} 18%, transparent)`,
      }}
    >
      {label}
    </span>
  );
}

export function DraftClient({
  code,
  roomId,
  myUserId,
  isHost,
  config,
  draftStartedAt,
  initial,
  players: initialPlayers,
}: {
  code: string;
  roomId: string;
  myUserId: string;
  isHost: boolean;
  config: { teamSize: number; draftSeconds: number; retries: number };
  draftStartedAt: string | null;
  initial: DraftState;
  players: { userId: string; nickname: string; draftComplete: number }[];
}) {
  const router = useRouter();
  const formation = useMemo(() => getFormation(initial.formation), [initial.formation]);
  const [, startTx] = useTransition();
  const [busy, setBusy] = useState(false);

  const [roll, setRoll] = useState<RolledSquad | null>(initial.roll);
  const [placed, setPlaced] = useState<PlacedSlot[]>(initial.placed);
  const [retriesLeft, setRetriesLeft] = useState(initial.retriesLeft);
  const [teamName, setTeamName] = useState(initial.displayName);
  const [query, setQuery] = useState('');
  const [players, setPlayers] = useState(initialPlayers);
  const [saved, setSaved] = useState(initial.complete);
  const [selected, setSelected] = useState<SquadEdition | null>(null);

  // Timer (now=null en SSR y primer render → evita mismatch de hidratación)
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const secondsLeft =
    now !== null && draftStartedAt
      ? Math.max(0, Math.round((new Date(draftStartedAt).getTime() + config.draftSeconds * 1000 - now) / 1000))
      : config.draftSeconds;
  const progress = config.draftSeconds ? secondsLeft / config.draftSeconds : 0;

  // Realtime readiness + arranque
  const refreshLobby = useCallback(async () => {
    const r = await getLobby({ code });
    if (!r.ok) return;
    setPlayers(r.data.players.map((p) => ({ userId: p.userId, nickname: p.nickname, draftComplete: p.draftComplete })));
    if (r.data.state === 'matches') router.push(`/room/${code}/watch`);
  }, [code, router]);
  useRoomChannel({
    roomId,
    tables: [{ table: 'room_players' }, { table: 'rooms', column: 'id' }],
    onChange: refreshLobby,
    presenceUserId: myUserId,
  });

  const placedBySlot = useMemo(
    () => new Map(placed.map((p) => [p.positionSlot, p])),
    [placed],
  );
  const filledCount = placed.length;
  const complete = filledCount === formation.size;
  const teamRating = filledCount
    ? Math.round(placed.reduce((s, p) => s + p.rating, 0) / filledCount)
    : 0;

  function eligibleEmptySlots(ed: SquadEdition): FormationSlot[] {
    return formation.slots.filter(
      (s) => canFillSlot(ed.tokens, s.accepts) && !placedBySlot.has(s.id),
    );
  }

  // Animación de "tragamonedas" al tirar.
  const [rolling, setRolling] = useState(false);
  const [reelIdx, setReelIdx] = useState(0);

  function handleRoll() {
    if (rolling) return;
    setRolling(true);
    setSelected(null);
    const startMs = Date.now();
    const reel = setInterval(() => setReelIdx((i) => (i + 1) % REEL.length), 75);
    startTx(async () => {
      const r = await rollSquad({ code });
      const wait = Math.max(0, 1100 - (Date.now() - startMs));
      setTimeout(() => {
        clearInterval(reel);
        setRolling(false);
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        setRoll(r.data.roll);
        setRetriesLeft(r.data.retriesLeft);
      }, wait);
    });
  }

  function doPick(ed: SquadEdition, positionSlot: string) {
    setBusy(true);
    startTx(async () => {
      const r = await pickPlayer({ code, playerEditionId: ed.id, positionSlot });
      setBusy(false);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setPlaced(r.data.placed);
      setRoll(null); // hay que tirar de nuevo
      setSelected(null);
      setSaved(false);
    });
  }

  function onPlayerClick(ed: SquadEdition) {
    if (selected?.id === ed.id) {
      setSelected(null);
      return;
    }
    const elig = eligibleEmptySlots(ed);
    if (elig.length === 0) {
      toast.error('No hay puesto libre para sus posiciones.');
      return;
    }
    if (elig.length === 1) doPick(ed, elig[0].id);
    else setSelected(ed); // elegir slot en la cancha
  }

  function onSlotClick(slot: FormationSlot) {
    const occupant = placedBySlot.get(slot.id);
    if (occupant) {
      // sacar
      setBusy(true);
      startTx(async () => {
        const r = await removeSlot({ code, positionSlot: slot.id });
        setBusy(false);
        if (r.ok) {
          setPlaced(r.data.placed);
          setSaved(false);
        }
      });
      return;
    }
    if (selected && canFillSlot(selected.tokens, slot.accepts)) {
      doPick(selected, slot.id);
    }
  }

  function handleConfirm() {
    if (!complete) {
      toast.error(`Faltan ${formation.size - filledCount} jugadores.`);
      return;
    }
    startTx(async () => {
      const r = await confirmXI({ code, teamName });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setSaved(true);
      toast.success('¡Equipo listo!');
      refreshLobby();
    });
  }

  const [starting, setStarting] = useState(false);
  function handleStartTournament() {
    setStarting(true);
    startTx(async () => {
      const r = await startTournament({ code });
      setStarting(false);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      router.push(`/room/${code}/watch`);
    });
  }

  const readyCount = players.filter((p) => p.draftComplete).length;
  const filteredEditions = roll
    ? roll.editions.filter((e) => e.name.toLowerCase().includes(query.trim().toLowerCase()))
    : [];

  return (
    <>
      <Navbar step={2} code={code} />

      {/* Progreso + timer */}
      <div className="border-border/60 bg-card/30 border-b">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 py-2">
          <span className="mnd-label shrink-0">DRAFT EN CURSO</span>
          <div className="bg-muted/40 h-1.5 flex-1 overflow-hidden rounded-full">
            <div className="bg-primary h-full rounded-full transition-[width] duration-500" style={{ width: `${progress * 100}%` }} />
          </div>
          <span className={cn('shrink-0 font-display text-2xl font-black tabular-nums', secondsLeft <= 20 ? 'text-destructive' : 'text-foreground')}>
            {fmtTime(secondsLeft)}
          </span>
        </div>
      </div>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-4 px-4 py-4 lg:grid-cols-2">
        {/* POOL / TIRADA */}
        <section className="border-border/60 bg-card/40 flex flex-col rounded-xl border">
          <div className="flex items-center justify-between p-4">
            <p className="font-mono text-sm font-bold tracking-wider">
              <span className="text-primary">POOL</span> SELECCIÓN
            </p>
            <Button onClick={handleRoll} disabled={rolling || busy || (!!roll && retriesLeft <= 0)} variant={roll ? 'outline' : 'default'} className="font-mono">
              {rolling ? '🎲 TIRANDO…' : roll ? `🎲 RE-TIRAR (${retriesLeft})` : '🎲 TIRAR'}
            </Button>
          </div>

          {rolling ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 p-10 text-center">
              <span className="inline-block animate-spin text-5xl">🎲</span>
              <div className="flex flex-col items-center gap-1">
                <span className="text-5xl">{REEL[reelIdx].flag}</span>
                <span className="mnd-title text-3xl opacity-90">{REEL[reelIdx].name}</span>
              </div>
              <span className="mnd-label">TIRANDO LA SELECCIÓN…</span>
            </div>
          ) : !roll ? (
            <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center font-mono text-sm">
              <span className="text-4xl">🎲</span>
              {complete ? '¡XI completo! Confirmá abajo.' : 'Tirá para que te toque una selección. Elegí UN jugador de ahí.'}
            </div>
          ) : (
            <>
              <div className="border-border/40 mx-4 flex items-center gap-3 rounded-lg border bg-background/40 p-3">
                <span className="text-2xl">{roll.source.flagUrl || '🏳️'}</span>
                <div className="min-w-0">
                  <p className="mnd-title truncate text-2xl">{roll.source.teamName}</p>
                  <p className="mnd-label">MUNDIAL {roll.source.year} · {roll.source.confederation}</p>
                </div>
                <div className="ml-auto text-right">
                  <p className="mnd-label">OVR</p>
                  <p className="mnd-glow font-display text-3xl font-black">{roll.source.ovr}</p>
                </div>
              </div>

              <div className="p-4 pb-2">
                <Input placeholder="Buscar jugador…" value={query} onChange={(e) => setQuery(e.target.value)} className="font-mono" />
              </div>

              <ul className="max-h-[42vh] flex-1 overflow-y-auto px-2 pb-2">
                {filteredEditions.map((ed) => {
                  const isSel = selected?.id === ed.id;
                  const noSpace = eligibleEmptySlots(ed).length === 0;
                  return (
                    <li key={ed.id}>
                      <button
                        onClick={() => onPlayerClick(ed)}
                        disabled={busy || noSpace}
                        title={noSpace ? 'No te queda lugar para sus posiciones' : undefined}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors',
                          noSpace
                            ? 'cursor-not-allowed opacity-30 blur-[1.2px] grayscale'
                            : isSel
                              ? 'bg-primary/15 ring-primary/60 ring-1'
                              : 'hover:bg-primary/10',
                        )}
                      >
                        <span className="text-muted-foreground w-6 shrink-0 text-right font-mono text-xs">{ed.shirtNumber ?? '–'}</span>
                        <span className="flex-1 truncate font-semibold">{ed.name}</span>
                        <PosBadge line={ed.position} label={ed.rawPosition || ed.position} />
                        <span className="w-8 text-right font-display text-lg font-black tabular-nums">{ed.rating}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="text-muted-foreground/70 px-4 pb-3 font-mono text-xs">
                {selected
                  ? `Elegí en la cancha dónde poner a ${selected.name} →`
                  : 'Click en un jugador para sumarlo (1 por selección)'}
              </p>
            </>
          )}
        </section>

        {/* CANCHA */}
        <section className="border-border/60 bg-card/40 flex flex-col rounded-xl border">
          <div className="flex items-center justify-between p-4">
            <p className="font-mono text-sm font-bold tracking-wider">
              <span className="text-primary">XI</span>{' '}
              <input value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="Nombre del equipo" maxLength={24} className="bg-transparent font-mono outline-none placeholder:text-muted-foreground/50" />
            </p>
            <span className="mnd-label">{formation.name}</span>
          </div>

          <div className="relative mx-4 mb-3 flex-1 overflow-hidden rounded-lg border border-primary/20 bg-[oklch(0.24_0.05_155)]">
            <div className="mnd-scanlines absolute inset-0 opacity-40" />
            <div className="absolute inset-x-0 top-1/2 h-px bg-primary/15" />
            <div className="absolute left-1/2 top-1/2 size-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/15" />
            <div className="aspect-[3/4] w-full sm:aspect-[4/5]" />
            {formation.slots.map((slot) => (
              <PitchSlot
                key={slot.id}
                slot={slot}
                occupant={placedBySlot.get(slot.id)}
                highlight={!!selected && canFillSlot(selected.tokens, slot.accepts) && !placedBySlot.has(slot.id)}
                dimmed={!!selected && !placedBySlot.has(slot.id) && !canFillSlot(selected.tokens, slot.accepts)}
                onClick={() => onSlotClick(slot)}
              />
            ))}
          </div>
        </section>
      </main>

      {/* Barra inferior */}
      <div className="border-border/60 bg-card/60 sticky bottom-0 border-t backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <div>
            <p className="mnd-label">RATING DEL EQUIPO</p>
            <p className="font-display text-2xl font-black">{teamRating}</p>
          </div>
          <div>
            <p className="mnd-label">RE-TIROS</p>
            <p className="font-display text-2xl font-black">{retriesLeft}</p>
          </div>
          <div className="ml-auto flex items-center gap-4">
            <span className="mnd-label">{readyCount}/{players.length} LISTOS</span>
            <span className="font-mono text-sm"><span className="text-primary font-bold">{filledCount}</span>/{formation.size}</span>
            <Button onClick={handleConfirm} disabled={!complete} variant={saved ? 'secondary' : 'default'} className="font-mono">
              {saved ? '✓ LISTO' : complete ? 'CONFIRMAR XI →' : `FALTAN ${formation.size - filledCount}`}
            </Button>
            {isHost && (
              <Button onClick={handleStartTournament} disabled={starting} variant="outline" className="font-mono">
                {starting ? 'SIMULANDO…' : 'ARRANCAR TORNEO →'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function PitchSlot({
  slot,
  occupant,
  highlight,
  dimmed,
  onClick,
}: {
  slot: FormationSlot;
  occupant?: PlacedSlot;
  highlight: boolean;
  dimmed: boolean;
  onClick: () => void;
}) {
  const color = positionColorVar(slot.line);
  return (
    <button
      onClick={onClick}
      className={cn(
        'absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-200',
        highlight && 'z-10 scale-125',
        dimmed && 'opacity-20 blur-[1.5px]',
      )}
      style={{ left: `${slot.x}%`, top: `${100 - slot.y}%` }}
      title={occupant ? `${occupant.name} — quitar` : slot.label}
    >
      {occupant ? (
        <span className="flex flex-col items-center gap-0.5">
          <span className="grid size-11 place-items-center rounded-full border-2 bg-background/80 font-display text-lg font-black" style={{ borderColor: color }}>
            {occupant.rating}
          </span>
          <span className="max-w-[72px] truncate text-center text-xs font-semibold">{occupant.name}</span>
          <span className="text-muted-foreground font-mono text-[9px]">
            {occupant.sourceCode} &apos;{String(occupant.sourceYear).slice(2)}
          </span>
        </span>
      ) : (
        <span className="flex flex-col items-center gap-1">
          <span
            className={cn(
              'grid size-11 place-items-center rounded-full text-xl font-black transition-all',
              highlight
                ? 'bg-primary text-primary-foreground animate-pulse border-2 border-primary'
                : 'border-2 border-dashed border-muted-foreground/40 text-muted-foreground/60',
            )}
            style={
              highlight
                ? {
                    boxShadow:
                      '0 0 0 4px color-mix(in oklch, var(--primary) 30%, transparent), 0 0 18px color-mix(in oklch, var(--primary) 70%, transparent)',
                  }
                : undefined
            }
          >
            +
          </span>
          <span
            className={cn(
              'font-mono text-[10px] font-bold tracking-widest',
              highlight ? 'text-primary mnd-glow' : 'text-muted-foreground',
            )}
          >
            {slot.label}
          </span>
        </span>
      )}
    </button>
  );
}
