'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createRoom, joinRoom } from '@/app/_actions/rooms';
import { formatCode, normalizeCode } from '@/lib/room-code';

export default function HomePage() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [nickname, setNickname] = useState('');
  const [joinCode, setJoinCode] = useState('');

  function handleCreate() {
    if (!nickname.trim()) return toast.error('Poné un nickname.');
    start(async () => {
      const r = await createRoom({ nickname });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      router.push(`/room/${r.data.code}`);
    });
  }

  function handleJoin() {
    if (!nickname.trim()) return toast.error('Poné un nickname.');
    if (normalizeCode(joinCode).length < 6) return toast.error('Código inválido.');
    start(async () => {
      const r = await joinRoom({ code: joinCode, nickname });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      router.push(`/room/${r.data.code}`);
    });
  }

  return (
    <>
      <Navbar />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center gap-10 px-4 py-12">
        <div className="text-center">
          <p className="mnd-label mb-3">PARTY GAME · MUNDIALES DE TODAS LAS ÉPOCAS</p>
          <h1 className="mnd-title mnd-glow text-6xl sm:text-7xl">MUNDIALAZO</h1>
          <p className="text-muted-foreground mt-4 max-w-md font-mono text-sm">
            Tirás una selección, armás tu XI y lo metés en un Mundial simulado
            minuto a minuto contra tus compañeros.
          </p>
        </div>

        <div className="grid w-full max-w-3xl gap-4 sm:grid-cols-[1fr_auto_1fr]">
          {/* Crear */}
          <section className="border-border/60 bg-card/40 mnd-scanlines flex flex-col gap-4 rounded-xl border p-6">
            <p className="mnd-label">CREAR SALA</p>
            <Input
              placeholder="Tu nickname"
              value={nickname}
              maxLength={24}
              onChange={(e) => setNickname(e.target.value)}
              className="font-mono"
            />
            <Button onClick={handleCreate} disabled={pending} className="w-full">
              CREAR SALA →
            </Button>
            <p className="text-muted-foreground/70 font-mono text-xs">
              Sos el host: configurás la partida e invitás.
            </p>
          </section>

          <div className="hidden items-center justify-center sm:flex">
            <span className="mnd-label">o</span>
          </div>

          {/* Unirse */}
          <section className="border-border/60 bg-card/40 mnd-scanlines flex flex-col gap-4 rounded-xl border p-6">
            <p className="mnd-label">UNIRSE</p>
            <Input
              placeholder="CÓDIGO (ABC-123)"
              value={joinCode}
              onChange={(e) => setJoinCode(formatCode(e.target.value))}
              className="font-mono tracking-widest uppercase"
            />
            <Input
              placeholder="Tu nickname"
              value={nickname}
              maxLength={24}
              onChange={(e) => setNickname(e.target.value)}
              className="font-mono"
            />
            <Button
              onClick={handleJoin}
              disabled={pending}
              variant="secondary"
              className="w-full"
            >
              ENTRAR →
            </Button>
          </section>
        </div>
      </main>
    </>
  );
}
