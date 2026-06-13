import { notFound } from 'next/navigation';

import { getUserId } from '@/lib/auth';
import { loadRoom } from '@/lib/rooms';
import { listWorldCups } from '@/lib/worldcups';

import { JoinGate } from './join-gate';
import { LobbyClient } from './lobby-client';

export default async function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const userId = await getUserId();
  if (!userId) notFound();

  const loaded = await loadRoom(code, userId);
  if (!loaded) notFound();

  const { room, players, me, isHost } = loaded;

  // Visitante por link que todavía no entró a la sala.
  if (!me) {
    return <JoinGate code={room.code} />;
  }

  const worldCups = await listWorldCups();

  return (
    <LobbyClient
      code={room.code}
      roomId={room.id}
      myUserId={userId}
      isHost={isHost}
      worldCups={worldCups}
      initial={{
        state: room.state,
        hostUserId: room.hostUserId,
        config: room.config,
        players: players.map((p) => ({
          userId: p.userId,
          nickname: p.nickname,
          teamName: p.teamName,
          draftComplete: p.draftComplete,
        })),
      }}
    />
  );
}
