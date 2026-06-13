'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import {
  getLobby,
  startDraft,
  updateConfig,
  type LobbySnapshot,
} from '@/app/_actions/rooms';
import { useRoomChannel } from '@/hooks/use-room-channel';
import { avatarColor, initial } from '@/lib/colors';
import { formatCode } from '@/lib/room-code';
import { cn } from '@/lib/utils';
import type { RoomConfig } from '@/db/schema';
import type { WorldCupOption } from '@/lib/worldcups';

const DRAFT_TIMES = [
  { v: 120, label: '2:00' },
  { v: 180, label: '3:00' },
  { v: 300, label: '5:00' },
];
const TEAM_SIZES = [
  { v: 7, label: '7' },
  { v: 9, label: '9' },
  { v: 11, label: 'XI' },
];
const RETRY_OPTS = [0, 1, 2, 3];

function Seg({
  active,
  onClick,
  disabled,
  children,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'rounded-md border px-3 py-1.5 font-mono text-sm transition-colors',
        active
          ? 'bg-primary text-primary-foreground border-primary'
          : 'border-border/60 text-muted-foreground hover:text-foreground',
        disabled && 'cursor-default opacity-60',
      )}
    >
      {children}
    </button>
  );
}

export function LobbyClient({
  code,
  roomId,
  myUserId,
  isHost,
  worldCups,
  initial: initialSnap,
}: {
  code: string;
  roomId: string;
  myUserId: string;
  isHost: boolean;
  worldCups: WorldCupOption[];
  initial: LobbySnapshot;
}) {
  const router = useRouter();
  const [snap, setSnap] = useState<LobbySnapshot>(initialSnap);
  const [, startTx] = useTransition();

  const refresh = useCallback(async () => {
    const r = await getLobby({ code });
    if (r.ok) setSnap(r.data);
  }, [code]);

  const { onlineUserIds } = useRoomChannel({
    roomId,
    tables: [{ table: 'room_players' }, { table: 'rooms', column: 'id' }],
    onChange: refresh,
    presenceUserId: myUserId,
  });

  // Cuando el host arranca, todos saltan al draft.
  useEffect(() => {
    if (snap.state === 'draft') router.push(`/room/${code}/draft`);
    else if (snap.state === 'matches') router.push(`/room/${code}/watch`);
    else if (snap.state === 'results') router.push(`/room/${code}/results`);
  }, [snap.state, code, router]);

  const config = snap.config;
  const readyCount = snap.players.filter((p) => p.draftComplete).length;

  // Pool de mundiales: vacío = todos.
  const allIds = worldCups.map((w) => w.id);
  const selectedIds =
    config.worldCupIds && config.worldCupIds.length > 0
      ? new Set(config.worldCupIds)
      : new Set(allIds);

  function patchConfig(patch: Partial<RoomConfig>) {
    if (!isHost) return;
    setSnap((s) => ({ ...s, config: { ...s.config, ...patch } }));
    startTx(async () => {
      const r = await updateConfig({ code, config: patch });
      if (!r.ok) {
        toast.error(r.error);
        refresh();
      }
    });
  }

  function toggleWorldCup(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (next.size === 0) return toast.error('Tiene que entrar al menos un mundial.');
    patchConfig({ worldCupIds: next.size === allIds.length ? [] : [...next] });
  }

  function copyLink() {
    navigator.clipboard.writeText(window.location.href);
    toast.success('Link copiado');
  }

  function handleStart() {
    startTx(async () => {
      const r = await startDraft({ code });
      if (!r.ok) toast.error(r.error);
    });
  }

  return (
    <>
      <Navbar step={1} code={code} />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mnd-label">SALA DE JUEGO · ESPERANDO JUGADORES</p>
            <h1 className="mnd-title text-5xl">EL VESTUARIO</h1>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={copyLink} className="font-mono">
              COPIAR LINK
            </Button>
            <Button variant="outline" onClick={copyLink} className="font-mono">
              COMPARTIR EN SLACK
            </Button>
          </div>
        </div>

        {/* Código */}
        <div className="border-border/60 bg-card/40 mnd-scanlines rounded-xl border p-8 text-center">
          <p className="mnd-label mb-4">CÓDIGO DE SALA</p>
          <p className="mnd-glow font-display text-6xl font-black tracking-widest sm:text-7xl">
            {formatCode(code)}
          </p>
          <p className="text-muted-foreground mt-4 font-mono text-sm">
            Compartí el código o el link y entran con un nickname
          </p>
        </div>

        {/* En la sala */}
        <section className="border-border/60 bg-card/40 rounded-xl border p-5">
          <div className="mb-4 flex items-center justify-between">
            <p className="font-mono text-sm font-bold tracking-wider">
              <span className="text-primary">{snap.players.length.toString().padStart(2, '0')}</span>{' '}
              EN LA SALA
            </p>
            <p className="mnd-label">
              {readyCount}/{snap.players.length} LISTOS
            </p>
          </div>
          <ul className="flex flex-col gap-2">
            {snap.players.map((p) => {
              const online = onlineUserIds.has(p.userId);
              const isPlayerHost = p.userId === snap.hostUserId;
              return (
                <li
                  key={p.userId}
                  className="border-border/40 bg-background/40 flex items-center gap-3 rounded-lg border px-4 py-3"
                >
                  <span
                    className="grid size-9 place-items-center rounded-md font-bold text-black"
                    style={{ backgroundColor: avatarColor(p.userId) }}
                  >
                    {initial(p.nickname)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{p.nickname}</p>
                    <p className="text-muted-foreground truncate font-mono text-xs">
                      {p.teamName || '—'}
                    </p>
                  </div>
                  <div className="ml-auto flex items-center gap-3">
                    {isPlayerHost && (
                      <span className="border-primary/40 text-primary rounded border px-2 py-0.5 font-mono text-[10px] tracking-widest">
                        HOST
                      </span>
                    )}
                    {p.draftComplete ? (
                      <span className="text-primary font-mono text-xs">LISTO</span>
                    ) : (
                      <span
                        className={cn(
                          'size-2.5 rounded-full',
                          online ? 'bg-primary' : 'bg-muted-foreground/30',
                        )}
                        title={online ? 'online' : 'offline'}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Config del host */}
        <section className="border-border/60 bg-card/40 rounded-xl border p-5">
          <p className="mb-5 font-mono text-sm font-bold tracking-wider">
            <span className="text-primary">CFG</span> CONFIGURACIÓN DEL HOST
            {!isHost && (
              <span className="text-muted-foreground ml-2 font-normal">
                · solo lectura (espera al host)
              </span>
            )}
          </p>

          <div className="flex flex-col divide-y divide-border/40">
            <ConfigRow title="Tamaño del equipo" sub="Jugadores por XI">
              {TEAM_SIZES.map((t) => (
                <Seg
                  key={t.v}
                  active={config.teamSize === t.v}
                  disabled={!isHost}
                  onClick={() => patchConfig({ teamSize: t.v })}
                >
                  {t.label}
                </Seg>
              ))}
            </ConfigRow>

            <ConfigRow title="Tiempo de draft" sub="Timer compartido">
              {DRAFT_TIMES.map((t) => (
                <Seg
                  key={t.v}
                  active={config.draftSeconds === t.v}
                  disabled={!isHost}
                  onClick={() => patchConfig({ draftSeconds: t.v })}
                >
                  {t.label}
                </Seg>
              ))}
            </ConfigRow>

            <ConfigRow title="Reintentos" sub="Re-rolls por jugador">
              {RETRY_OPTS.map((n) => (
                <Seg
                  key={n}
                  active={config.retries === n}
                  disabled={!isHost}
                  onClick={() => patchConfig({ retries: n })}
                >
                  {n}
                </Seg>
              ))}
            </ConfigRow>

            <div className="py-4">
              <p className="font-mono text-sm">Mundiales en el pool</p>
              <p className="mnd-label mb-3">Qué ediciones entran al draft</p>
              <div className="flex flex-wrap gap-2">
                {worldCups.map((w) => (
                  <Seg
                    key={w.id}
                    active={selectedIds.has(w.id)}
                    disabled={!isHost}
                    onClick={() => toggleWorldCup(w.id)}
                  >
                    {w.year}
                  </Seg>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between">
            <p className="text-muted-foreground font-mono text-xs">
              XI de una sola selección · {config.tournamentSize} equipos
              (relleno con bots)
            </p>
            {isHost ? (
              <Button onClick={handleStart} className="font-mono">
                ARRANCAR DRAFT →
              </Button>
            ) : (
              <span className="mnd-label">ESPERANDO AL HOST…</span>
            )}
          </div>
        </section>
      </main>
    </>
  );
}

function ConfigRow({
  title,
  sub,
  children,
}: {
  title: string;
  sub: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div>
        <p className="font-mono text-sm">{title}</p>
        <p className="mnd-label">{sub}</p>
      </div>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}
