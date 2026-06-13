import { notFound, redirect } from 'next/navigation';

import { getUserId } from '@/lib/auth';
import { loadRoom } from '@/lib/rooms';
import { getBracketView } from '@/lib/tournament-read';

import { BracketClient } from './bracket-client';

export default async function BracketPage({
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
  if (room.state === 'lobby' || room.state === 'draft')
    redirect(`/room/${code}`);

  const view = await getBracketView(room.id);

  return (
    <BracketClient
      code={code}
      isHost={isHost}
      view={view}
      teamCount={room.config.tournamentSize}
    />
  );
}
