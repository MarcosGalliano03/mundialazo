import { notFound, redirect } from 'next/navigation';

import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/db';
import { rooms, userTeams } from '@/db/schema';
import { getUserId } from '@/lib/auth';
import { loadRoom } from '@/lib/rooms';
import {
  getBracketView,
  getMatchByOrder,
  getPresentation,
  type BracketSlotView,
  type MatchView,
  type PresentationData,
} from '@/lib/tournament-read';

import { WatchClient } from './watch-client';

export type WatchData =
  | { mode: 'recap'; presentation: PresentationData }
  | {
      mode: 'knockout';
      round: string;
      roundSlots: BracketSlotView[];
      myMatch: MatchView | null;
      /** true si el partido mostrado no es el del equipo del usuario. */
      spectating: boolean;
      roundElapsedMs: number;
    };

export default async function WatchPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const userId = await getUserId();
  if (!userId) notFound();
  const loaded = await loadRoom(code, userId);
  if (!loaded) notFound();
  const { room, me, isHost } = loaded;
  if (!me) redirect(`/room/${code}`);
  if (room.state === 'lobby') redirect(`/room/${code}`);
  if (room.state === 'draft') redirect(`/room/${code}/draft`);
  if (room.state === 'results') redirect(`/room/${code}/results`);

  const round = room.knockoutRound;

  let data: WatchData;
  if (!round) {
    data = { mode: 'recap', presentation: await getPresentation(room.id, userId) };
  } else {
    const bracket = await getBracketView(room.id);
    const roundSlots = bracket.bracket
      .filter((b) => b.round === round)
      .sort((a, b) => a.slotIndex - b.slotIndex);
    const [myTeam] = await db
      .select({ id: userTeams.id })
      .from(userTeams)
      .where(and(eq(userTeams.roomId, room.id), eq(userTeams.userId, userId)))
      .limit(1);
    const mySlot = myTeam
      ? roundSlots.find((s) => s.teamA?.id === myTeam.id || s.teamB?.id === myTeam.id)
      : undefined;

    let myMatch: MatchView | null = null;
    let spectating = false;
    if (mySlot && mySlot.matchOrder != null) {
      myMatch = await getMatchByOrder(room.id, mySlot.matchOrder);
    } else {
      // Eliminado: en la final todos miran la final; en cuartos/semis, un
      // partido destacado con un usuario real.
      const realUserIn = (s: BracketSlotView) =>
        (s.teamA && !s.teamA.isBot) || (s.teamB && !s.teamB.isBot);
      const featured =
        round === 'final' ? roundSlots[0] : roundSlots.find(realUserIn) ?? roundSlots[0];
      if (featured && featured.matchOrder != null) {
        myMatch = await getMatchByOrder(room.id, featured.matchOrder);
        spectating = true;
      }
    }

    const [{ elapsed }] = await db
      .select({
        elapsed: sql<number>`coalesce((extract(epoch from (now() - ${rooms.playbackStartedAt})) * 1000), 0)::double precision`,
      })
      .from(rooms)
      .where(eq(rooms.id, room.id));
    data = {
      mode: 'knockout',
      round,
      roundSlots,
      myMatch,
      spectating,
      roundElapsedMs: Math.max(0, Math.round(elapsed)),
    };
  }

  return (
    <WatchClient
      code={room.code}
      roomId={room.id}
      myUserId={userId}
      isHost={isHost}
      data={data}
    />
  );
}
