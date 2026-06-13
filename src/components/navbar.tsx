import Link from 'next/link';

import { cn } from '@/lib/utils';
import { formatCode } from '@/lib/room-code';

const STEPS = ['01', '02', '03', '04', '05'] as const;

/** Barra superior: marca + stepper 01–05 + código de sala. */
export function Navbar({
  step,
  code,
  live = false,
}: {
  /** Paso activo 1..5 (lobby, draft, en vivo, cuadro, resultados). */
  step?: number;
  code?: string;
  live?: boolean;
}) {
  return (
    <header className="border-border/60 bg-card/40 sticky top-0 z-30 border-b backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4">
        <Link href="/" className="flex items-center gap-2">
          <span className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-md font-display text-sm font-black">
            M
          </span>
          <span className="mnd-glow font-mono text-sm font-bold tracking-widest">
            MUNDIALAZO
          </span>
        </Link>

        <nav className="ml-2 hidden items-center gap-1 sm:flex">
          {STEPS.map((s, i) => {
            const active = step === i + 1;
            return (
              <span
                key={s}
                className={cn(
                  'flex items-center gap-1.5 rounded px-2 py-1 font-mono text-xs',
                  active
                    ? 'text-primary border-primary/40 border-b-2'
                    : 'text-muted-foreground/50',
                )}
              >
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    active ? 'bg-primary' : 'bg-muted-foreground/30',
                  )}
                />
                {s}
              </span>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {live && (
            <span className="flex items-center gap-1.5 font-mono text-xs tracking-widest text-red-400">
              <span className="size-2 animate-pulse rounded-full bg-red-500" />
              EN VIVO
            </span>
          )}
          {code && (
            <span className="border-border/60 bg-background/60 rounded-md border px-3 py-1.5 font-mono text-xs tracking-widest">
              <span className="text-muted-foreground">SALA · </span>
              <span className="mnd-glow font-bold">{formatCode(code)}</span>
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
