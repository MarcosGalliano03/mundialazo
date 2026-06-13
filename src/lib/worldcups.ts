import 'server-only';

import { asc } from 'drizzle-orm';

import { db } from '@/db';
import { worldCups } from '@/db/schema';

export interface WorldCupOption {
  id: string;
  year: number;
}

/** Lista de mundiales (para los toggles del pool del draft). */
export async function listWorldCups(): Promise<WorldCupOption[]> {
  return db
    .select({ id: worldCups.id, year: worldCups.year })
    .from(worldCups)
    .orderBy(asc(worldCups.year));
}
