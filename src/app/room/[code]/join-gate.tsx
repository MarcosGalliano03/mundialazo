'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { joinRoom } from '@/app/_actions/rooms';
import { formatCode } from '@/lib/room-code';

/** Pantalla para entrar a una sala existente (llegaste por link). */
export function JoinGate({ code }: { code: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [nickname, setNickname] = useState('');

  function handleJoin() {
    if (!nickname.trim()) return toast.error('Poné un nickname.');
    start(async () => {
      const r = await joinRoom({ code, nickname });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <>
      <Navbar step={1} code={code} />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-4">
        <div className="text-center">
          <p className="mnd-label mb-2">TE INVITARON A</p>
          <p className="mnd-glow font-mono text-3xl font-bold tracking-widest">
            {formatCode(code)}
          </p>
        </div>
        <div className="border-border/60 bg-card/40 mnd-scanlines flex w-full flex-col gap-4 rounded-xl border p-6">
          <Input
            placeholder="Tu nickname"
            value={nickname}
            maxLength={24}
            autoFocus
            onChange={(e) => setNickname(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
            className="font-mono"
          />
          <Button onClick={handleJoin} disabled={pending} className="w-full">
            ENTRAR AL VESTUARIO →
          </Button>
        </div>
      </main>
    </>
  );
}
