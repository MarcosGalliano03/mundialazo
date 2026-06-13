import { notFound, redirect } from 'next/navigation';

import { getUserId } from '@/lib/auth';
import { getDraftState } from '@/lib/draft';
import { loadRoom } from '@/lib/rooms';

import { DraftClient } from './draft-client';

export default async function DraftPage({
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
  if (!me) redirect(`/room/${code}`);

  if (room.state === 'lobby') redirect(`/room/${code}`);
  if (room.state === 'matches') redirect(`/room/${code}/watch`);
  if (room.state === 'results') redirect(`/room/${code}/results`);

  const draft = await getDraftState({
    roomId: room.id,
    userId,
    config: room.config,
  });

  return (
    <DraftClient
      code={room.code}
      roomId={room.id}
      myUserId={userId}
      isHost={isHost}
      config={{
        teamSize: room.config.teamSize,
        draftSeconds: room.config.draftSeconds,
        retries: room.config.retries,
      }}
      draftStartedAt={room.draftStartedAt?.toISOString() ?? null}
      initial={draft}
      players={players.map((p) => ({
        userId: p.userId,
        nickname: p.nickname,
        draftComplete: p.draftComplete,
      }))}
    />
  );
}
