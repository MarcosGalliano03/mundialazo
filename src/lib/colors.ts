// Color determinístico para avatares de jugadores (inicial coloreada del diseño).
const AVATAR_COLORS = [
  '#4ade80', // verde
  '#fbbf24', // ámbar
  '#f87171', // rojo
  '#60a5fa', // azul
  '#c084fc', // violeta
  '#a3e635', // lima
  '#22d3ee', // cyan
  '#fb923c', // naranja
];

export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function initial(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

// Color de badge por línea de posición.
export function positionColorVar(position: 'GK' | 'DEF' | 'MID' | 'FWD'): string {
  switch (position) {
    case 'GK':
      return 'var(--pos-gk)';
    case 'DEF':
      return 'var(--pos-def)';
    case 'MID':
      return 'var(--pos-mid)';
    case 'FWD':
      return 'var(--pos-fwd)';
  }
}
