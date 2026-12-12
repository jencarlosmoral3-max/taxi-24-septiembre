// Suscripcion a un canal Broadcast PRIVADO (rider:{uid}, driver:{uid}, trip:{ride_id}). Solo el servidor emite
// (private.notify); el cliente solo escucha. Nada de postgres_changes.
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useEffect, useRef } from 'react';

import { useSession } from './auth';
import { supabase } from './supabase';

export type BroadcastHandler = (event: string, payload: Record<string, unknown>) => void;

const RETRY_MS = 3000;

// topic null = sin suscripcion. onSubscribed corre en cada (re)conexion: ahi se refresca lo que se pudo perder.
// Se vuelve a suscribir al cambiar topic o usuario; al desmontar se cierra el canal. El token se renueva solo
// (supabase-js llama a realtime.setAuth en cada refresco), aqui se fija el inicial antes de unirse.
export function useBroadcast(topic: string | null, onEvent: BroadcastHandler, onSubscribed?: () => void) {
  const uid = useSession()?.user.id;
  const handler = useRef(onEvent);
  const resync = useRef(onSubscribed);
  useEffect(() => {
    handler.current = onEvent;
    resync.current = onSubscribed;
  });

  useEffect(() => {
    if (!topic || !uid) return;
    let dead = false;
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const join = async () => {
      const { data } = await supabase.auth.getSession();
      if (dead) return;
      await supabase.realtime.setAuth(data.session?.access_token ?? null);
      if (dead) return;
      // supabase-js devuelve el canal viejo si el topic ya existe: se quita antes de crear el nuevo.
      for (const old of supabase.getChannels().filter((c) => c.topic === `realtime:${topic}`)) await supabase.removeChannel(old);
      if (dead) return;
      const ch = supabase.channel(topic, { config: { private: true } });
      channel = ch;
      ch.on('broadcast', { event: '*' }, (m) => handler.current(m.event, (m.payload ?? {}) as Record<string, unknown>)).subscribe((status) => {
        if (dead || channel !== ch) return;
        if (status === 'SUBSCRIBED') resync.current?.();
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          // Rejoin manual: el canal con error (p. ej. RLS aun sin ver el viaje) no se recupera solo.
          channel = null;
          supabase.removeChannel(ch);
          timer = setTimeout(start, RETRY_MS);
        }
      });
    };
    // Si getSession/setAuth/removeChannel rechazan (sin red al unirse) no hay otro disparador: se reintenta por el mismo camino.
    const start = () =>
      join().catch(() => {
        if (!dead) timer = setTimeout(start, RETRY_MS);
      });
    start();

    return () => {
      dead = true;
      clearTimeout(timer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [topic, uid]);
}
