// Mensajes rápidos del viaje: consulta de `ride_messages` (RLS) + envío optimista con reintento (mismo client_id).
// El aviso en vivo llega por el broadcast que ya escuchan RideSync/DriverSync (invalidan ['ride-messages']); el sondeo de 5 s es el respaldo.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, Vibration } from 'react-native';

import { useSession } from './auth';
import { SEND_COOLDOWN_MS, isFreshIncoming, latestIncoming, outReducer, retryable, textOf, type MsgRow } from './messagesCore';
import { RideError, rideErrorMessage, uuidv4 } from './rideCore';
import { unwrap } from './rides';
import { supabase } from './supabase';

export const rideMessagesKey = (rideId: string | undefined) => ['ride-messages', rideId] as const;

type SendVars = { rideId: string; id: string; code: string };
export const sendRideMessage = ({ rideId, id, code }: SendVars): Promise<void> =>
  unwrap(supabase.rpc('send_ride_message', { p_ride_id: rideId, p_code: code, p_client_id: id })).then(() => undefined);

export function useRideMessages(rideId: string | undefined) {
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: rideMessagesKey(rideId),
    enabled: !!rideId && !!uid,
    refetchInterval: 5000, // solo mientras la pantalla del viaje está montada
    queryFn: async ({ signal }): Promise<MsgRow[]> => {
      const { data, error } = await supabase.from('ride_messages').select('id,sender_id,code,created_at').eq('ride_id', rideId!).order('created_at', { ascending: false }).limit(20).abortSignal(signal);
      if (error) throw new RideError(error);
      return data ?? [];
    },
  });
  const incoming = latestIncoming(q.data, uid);

  // Línea base: la primera lectura (o el cambio de viaje) no vibra; un mensaje nuevo con la app abierta sí.
  const seen = useRef<{ rideId?: string; id: string | null | undefined }>({ id: undefined });
  useEffect(() => {
    if (!q.isSuccess) return;
    if (seen.current.rideId !== rideId) seen.current = { rideId, id: incoming?.id ?? null };
    else if (isFreshIncoming(seen.current.id, incoming)) {
      seen.current.id = incoming!.id;
      if (AppState.currentState === 'active') Vibration.vibrate(150);
    }
  }, [q.isSuccess, rideId, incoming]);

  const [out, dispatch] = useReducer(outReducer, []);
  const [cooling, setCooling] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (f: () => void, ms: number) => void timers.current.push(setTimeout(f, ms));

  const m = useMutation({
    mutationFn: sendRideMessage,
    onSuccess: (_, v) => {
      dispatch({ type: 'sent', id: v.id });
      later(() => dispatch({ type: 'remove', id: v.id }), 4000);
      void qc.invalidateQueries({ queryKey: rideMessagesKey(v.rideId) }); // sin esperar la relectura
    },
    onError: (e, v) => {
      const err = e instanceof RideError ? e : new RideError(e);
      dispatch({ type: 'failed', id: v.id, error: rideErrorMessage(err), canRetry: retryable(err.code) });
    },
  });

  const { mutate } = m;
  const send = useCallback(
    (code: string) => {
      if (!rideId || textOf(code) === null) return;
      const id = uuidv4();
      dispatch({ type: 'add', id, code });
      setCooling(true);
      later(() => setCooling(false), SEND_COOLDOWN_MS);
      mutate({ rideId, id, code });
    },
    [rideId, mutate],
  );
  const retry = useCallback(
    (id: string) => {
      const x = out.find((o) => o.id === id);
      if (!rideId || !x) return;
      dispatch({ type: 'retry', id });
      mutate({ rideId, id, code: x.code });
    },
    [rideId, out, mutate],
  );
  const dismiss = useCallback((id: string) => dispatch({ type: 'remove', id }), []);

  return { incoming, out, send, retry, dismiss, cooling };
}
