// Mensajes rápidos del viaje: consulta de `ride_messages` (RLS) + envío optimista con reintento (mismo client_id).
// El aviso en vivo llega por el broadcast que ya escuchan RideSync/DriverSync (invalidan ['ride-messages']); el sondeo de 5 s es el respaldo.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Vibration } from 'react-native';

import { useSession } from './auth';
import { SEND_COOLDOWN_MS, isFreshIncoming, isRepeatCode, latestIncoming, outReducer, retryable, savedPending, textOf, type MsgRole, type MsgRow } from './messagesCore';
import { RideError, rideErrorMessage, uuidv4 } from './rideCore';
import { unwrap } from './rides';
import { supabase } from './supabase';

export const rideMessagesKey = (rideId: string | undefined) => ['ride-messages', rideId] as const;

type SendVars = { rideId: string; id: string; code: string };
const sendRideMessage = ({ rideId, id, code }: SendVars): Promise<void> =>
  unwrap(supabase.rpc('send_ride_message', { p_ride_id: rideId, p_code: code, p_client_id: id })).then(() => undefined);

const WHO: Record<MsgRole, string> = { passenger: 'Conductor', driver: 'Pasajero' }; // quién habla a quien ve la pantalla

export function useRideMessages(rideId: string | undefined, role: MsgRole) {
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const onRows = useRef<(rows: MsgRow[]) => void>(() => {}); // lo fija más abajo: la relectura puede traer el id pendiente
  const q = useQuery({
    queryKey: rideMessagesKey(rideId),
    enabled: !!rideId && !!uid,
    refetchInterval: 5000, // solo mientras la pantalla del viaje está montada
    queryFn: async ({ signal }): Promise<MsgRow[]> => {
      const { data, error } = await supabase.from('ride_messages').select('id,sender_id,code,created_at').eq('ride_id', rideId!).order('created_at', { ascending: false }).limit(40).abortSignal(signal);
      if (error) throw new RideError(error);
      const rows = data ?? [];
      onRows.current(rows);
      return rows;
    },
  });
  const incoming = latestIncoming(q.data, uid);

  // Línea base: la primera lectura (o el cambio de viaje) no avisa; un mensaje nuevo con la app abierta vibra y,
  // si repite el código del anterior (el texto no cambia y el lector no lo anunciaría), se anuncia aparte.
  const seen = useRef<{ rideId?: string; row: MsgRow | null | undefined }>({ row: undefined });
  useEffect(() => {
    if (!q.isSuccess) return;
    if (seen.current.rideId !== rideId) seen.current = { rideId, row: incoming };
    else if (isFreshIncoming(seen.current.row === undefined ? undefined : (seen.current.row?.id ?? null), incoming)) {
      const repeat = isRepeatCode(seen.current.row, incoming!);
      seen.current.row = incoming;
      if (AppState.currentState === 'active') {
        Vibration.vibrate(150);
        if (repeat) AccessibilityInfo.announceForAccessibility(`${WHO[role]}: ${textOf(incoming!.code)}`);
      }
    }
  }, [q.isSuccess, rideId, incoming, role]);

  const [out, dispatch] = useReducer(outReducer, []);
  const [cooling, setCooling] = useState(false);
  const coolTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const clearTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { clearTimeout(coolTimer.current); clearTimeout(clearTimer.current); }, []);
  // Un solo temporizador de 5 s: el anterior se cancela (el límite del servidor cuenta desde el último mensaje guardado).
  const startCooldown = useCallback(() => {
    clearTimeout(coolTimer.current);
    setCooling(true);
    coolTimer.current = setTimeout(() => setCooling(false), SEND_COOLDOWN_MS);
  }, []);
  const markSent = useCallback(
    (id: string) => {
      dispatch({ type: 'sent', id });
      startCooldown();
      clearTimeout(clearTimer.current);
      clearTimer.current = setTimeout(() => dispatch({ type: 'remove', id }), 4000);
    },
    [startCooldown],
  );

  const m = useMutation({
    mutationFn: sendRideMessage,
    onSuccess: (_, v) => {
      markSent(v.id);
      void qc.invalidateQueries({ queryKey: rideMessagesKey(v.rideId) }); // sin esperar la relectura
    },
    onError: (e, v) => {
      const err = e instanceof RideError ? e : new RideError(e);
      dispatch({ type: 'failed', id: v.id, error: rideErrorMessage(err), canRetry: retryable(err.code) });
      if (err.code === 'message_rate_limited') startCooldown(); // espera y recién ahí deja reintentar
    },
  });

  // La relectura trae el id pendiente: el servidor sí lo guardó aunque la respuesta se perdiera.
  const outNow = useRef(out);
  useEffect(() => {
    outNow.current = out;
    onRows.current = (rows) => {
      const id = savedPending(outNow.current, rows);
      if (id) markSent(id);
    };
  });

  const { mutate } = m;
  const item = out[0];
  const sending = item?.status === 'sending';
  const send = useCallback(
    (code: string) => {
      if (!rideId || textOf(code) === null) return;
      const id = uuidv4();
      dispatch({ type: 'add', id, code });
      mutate({ rideId, id, code });
    },
    [rideId, mutate],
  );
  const retry = useCallback(() => {
    if (!rideId || !item) return;
    dispatch({ type: 'retry', id: item.id });
    mutate({ rideId, id: item.id, code: item.code }); // mismo client_id: el servidor es idempotente
  }, [rideId, item, mutate]);
  const dismiss = useCallback(() => item && dispatch({ type: 'remove', id: item.id }), [item]);

  return { incoming, out, send, retry, dismiss, busy: cooling || sending, cooling };
}
