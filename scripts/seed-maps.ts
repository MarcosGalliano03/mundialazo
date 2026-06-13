// Mapeos de normalización del seed de 7a0. Separado de seed.ts para revisar
// fácil. Si algo no te cierra, editá acá y volvé a correr el seed.

export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';
export type Confederation =
  | 'UEFA'
  | 'CONMEBOL'
  | 'CONCACAF'
  | 'CAF'
  | 'AFC'
  | 'OFC';

// ──────────────────────────────────────────────────────────────────────────
// Posiciones: token atómico de 7a0 → línea. En "MC/MD" manda el PRIMER token.
//   POR=portero · DFC=defensa central · LD/LI=laterales ·
//   MC=medio central · MD/MI=medios der/izq · DC=delantero centro ·
//   ED/EI=extremos der/izq (van a FWD: son el tridente del 4-3-3).
// ──────────────────────────────────────────────────────────────────────────
export const POSITION_TOKEN_MAP: Record<string, Position> = {
  POR: 'GK',
  DFC: 'DEF',
  LD: 'DEF',
  LI: 'DEF',
  MC: 'MID',
  MD: 'MID',
  MI: 'MID',
  DC: 'FWD',
  ED: 'FWD',
  EI: 'FWD',
};

/** Toma el primer token de "MC/MD/..." y lo mapea. Devuelve null si no mapea. */
export function positionFromRaw(raw: string | null): Position | null {
  if (!raw) return null;
  const first = raw.split('/')[0]?.trim().toUpperCase();
  return first ? POSITION_TOKEN_MAP[first] ?? null : null;
}

// ──────────────────────────────────────────────────────────────────────────
// Países: nombre de 7a0 (portugués) → ISO 3166-1 alpha-3 + confederación.
// Inglaterra/Escocia no tienen ISO alpha-3 estándar: se usan códigos FIFA
// (ENG/SCO). Australia se ubica en AFC (post-2006).
// ──────────────────────────────────────────────────────────────────────────
export const COUNTRY_MAP: Record<
  string,
  { iso: string; confederation: Confederation }
> = {
  Alemanha: { iso: 'DEU', confederation: 'UEFA' },
  Argentina: { iso: 'ARG', confederation: 'CONMEBOL' },
  Argélia: { iso: 'DZA', confederation: 'CAF' },
  Austrália: { iso: 'AUS', confederation: 'AFC' },
  Brasil: { iso: 'BRA', confederation: 'CONMEBOL' },
  Bulgária: { iso: 'BGR', confederation: 'UEFA' },
  Bélgica: { iso: 'BEL', confederation: 'UEFA' },
  Camarões: { iso: 'CMR', confederation: 'CAF' },
  Chile: { iso: 'CHL', confederation: 'CONMEBOL' },
  Colômbia: { iso: 'COL', confederation: 'CONMEBOL' },
  'Coreia do Sul': { iso: 'KOR', confederation: 'AFC' },
  'Costa Rica': { iso: 'CRI', confederation: 'CONCACAF' },
  'Costa do Marfim': { iso: 'CIV', confederation: 'CAF' },
  Croácia: { iso: 'HRV', confederation: 'UEFA' },
  Dinamarca: { iso: 'DNK', confederation: 'UEFA' },
  Equador: { iso: 'ECU', confederation: 'CONMEBOL' },
  Escócia: { iso: 'SCO', confederation: 'UEFA' },
  Espanha: { iso: 'ESP', confederation: 'UEFA' },
  'Estados Unidos': { iso: 'USA', confederation: 'CONCACAF' },
  França: { iso: 'FRA', confederation: 'UEFA' },
  Gana: { iso: 'GHA', confederation: 'CAF' },
  Grécia: { iso: 'GRC', confederation: 'UEFA' },
  Holanda: { iso: 'NLD', confederation: 'UEFA' },
  Inglaterra: { iso: 'ENG', confederation: 'UEFA' },
  Irlanda: { iso: 'IRL', confederation: 'UEFA' },
  Itália: { iso: 'ITA', confederation: 'UEFA' },
  Japão: { iso: 'JPN', confederation: 'AFC' },
  Marrocos: { iso: 'MAR', confederation: 'CAF' },
  México: { iso: 'MEX', confederation: 'CONCACAF' },
  Nigéria: { iso: 'NGA', confederation: 'CAF' },
  Paraguai: { iso: 'PRY', confederation: 'CONMEBOL' },
  Peru: { iso: 'PER', confederation: 'CONMEBOL' },
  Polônia: { iso: 'POL', confederation: 'UEFA' },
  Portugal: { iso: 'PRT', confederation: 'UEFA' },
  Romênia: { iso: 'ROU', confederation: 'UEFA' },
  Rússia: { iso: 'RUS', confederation: 'UEFA' },
  Senegal: { iso: 'SEN', confederation: 'CAF' },
  Suécia: { iso: 'SWE', confederation: 'UEFA' },
  Suíça: { iso: 'CHE', confederation: 'UEFA' },
  Sérvia: { iso: 'SRB', confederation: 'UEFA' },
  Tchéquia: { iso: 'CZE', confederation: 'UEFA' },
  Turquia: { iso: 'TUR', confederation: 'UEFA' },
  Ucrânia: { iso: 'UKR', confederation: 'UEFA' },
  Uruguai: { iso: 'URY', confederation: 'CONMEBOL' },
  Áustria: { iso: 'AUT', confederation: 'UEFA' },
};
