// GET /api/players — pool de player-editions con filtros.
//
// Query params (todos opcionales, los de lista aceptan CSV):
//   year|worldCup   ej. 2018,2014        filtra por año de mundial
//   country|team    ej. BRA,ARG          códigos ISO
//   position        ej. FWD,MID          GK|DEF|MID|FWD
//   confederation   ej. UEFA,CONMEBOL
//   minRating       ej. 85
//   maxRating       ej. 99
//   q               ej. ronaldo          búsqueda por nombre (substring)
//   sort            rating|name|year     (default rating)
//   order           asc|desc             (default desc)
//   limit           1..200               (default 50)
//   offset          >=0                  (default 0)
//
// Ej: /api/players?position=FWD&minRating=88&sort=rating&limit=20

import { NextResponse } from 'next/server';

import { getPlayerEditions, parsePlayerFilters } from '@/lib/players';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const filters = parsePlayerFilters(searchParams);

  try {
    const result = await getPlayerEditions(filters);
    return NextResponse.json(result);
  } catch (err) {
    console.error('[GET /api/players]', err);
    return NextResponse.json(
      { error: 'Error consultando el pool de jugadores.' },
      { status: 500 },
    );
  }
}
