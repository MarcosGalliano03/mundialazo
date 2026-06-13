'use client';

import { useEffect, useRef, useState } from 'react';

import { createClient } from '@/lib/supabase/client';

type ChangeHandler = () => void;

export interface RealtimeTable {
  table: string;
  /** Columna por la que filtrar el room id. Default 'room_id' ('id' para rooms). */
  column?: string;
}

/**
 * Suscribe a Postgres Changes de varias tablas filtradas por el id de sala y,
 * opcional, activa Presence (devuelve el set de userIds online). Llama `onChange`
 * ante cualquier cambio. Un solo canal por sala.
 */
export function useRoomChannel(opts: {
  roomId: string;
  tables: RealtimeTable[];
  onChange: ChangeHandler;
  presenceUserId?: string;
}) {
  const { roomId, tables, presenceUserId } = opts;
  const onChangeRef = useRef(opts.onChange);
  onChangeRef.current = opts.onChange;

  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const tablesKey = tables.map((t) => `${t.table}:${t.column ?? 'room_id'}`).join(',');

  useEffect(() => {
    if (!roomId) return;
    const supabase = createClient();
    const channel = supabase.channel(`room:${roomId}`, {
      config: { presence: { key: presenceUserId ?? '' } },
    });

    for (const spec of tablesKey.split(',')) {
      const [table, column] = spec.split(':');
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `${column}=eq.${roomId}` },
        () => onChangeRef.current(),
      );
    }

    if (presenceUserId) {
      channel.on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        setOnlineUserIds(new Set(Object.keys(state)));
      });
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED' && presenceUserId) {
        channel.track({ userId: presenceUserId, at: Date.now() });
      }
    });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId, tablesKey, presenceUserId]);

  return { onlineUserIds };
}
