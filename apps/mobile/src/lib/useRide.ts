// Viaje activo del pasajero: TanStack Query sobre `rides` (RLS) + canales Broadcast privados rider:{uid} y trip:{ride_id}.
// Los eventos solo avisan "algo cambio": la verdad se relee de la base (un evento perdido no deja el estado viejo).
import type { Enums } from '@vyro/db-types';
import { focusManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { Alert, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Place } from '@/store/tripDraft';

import { useSession } from './auth';
import { askPushPermission } from './push';
import { useBroadcast } from './realtime';
import { RideError, parsePoint, passengerEndText, type LatLng } from './rideCore';
import { getMyRidePin, getRideOffers, type VehicleKind } from './rides';
import { supabase } from './supabase';

export type RideStatus = Enums<'ride_status'> | 'idle'; // 'idle' = sin viaje

export type ActiveRide = {
  id: string;
  status: Enums<'ride_status'>;
  kind: VehicleKind;
  fareCents: number; // ofrecida
  finalFareCents: number | null;
  originText: string | null;
  destinationText: string | null;
  origin: LatLng | null;
  destination: LatLng | null;
  passengers: number;
  comment: string | null;
  driverId: string | null;
  vehicleId: string | null;
  createdAt: number;
  expiresAt: number;
  completedAt: number | null;
  rated: boolean; // ya lo califico (desde este u otro telefono)
  cancelReason: string | null; // texto libre del usuario o código fijo de un cierre (admin_closed, auto_closed)
};

const OPEN: RideStatus[] = ['requested', 'assigned', 'driver_arrived', 'in_progress'];
const TRIP: RideStatus[] = ['assigned', 'driver_arrived', 'in_progress'];
const RATE_WINDOW_MS = 30 * 60_000; // un viaje terminado sigue en pantalla de "fin" hasta calificar/omitir, o 30 min

type Session = {
  dismissed: string[]; // viajes terminados ya calificados u omitidos
  dismiss: (id: string) => void;
  driverPos: (LatLng & { rideId: string; at: number }) | null; // ultima posicion del conductor (evento `pos` de trip:{id})
  setDriverPos: (p: LatLng & { rideId: string; at: number }) => void;
};
// `dismissed` se persiste: al reabrir la app un viaje ya calificado u omitido no vuelve a la pantalla de "fin".
export const useRideSession = create<Session>()(
  persist(
    (set) => ({
      dismissed: [],
      dismiss: (id) => set((s) => ({ dismissed: [...s.dismissed, id].slice(-20) })),
      driverPos: null,
      setDriverPos: (driverPos) => set({ driverPos }),
    }),
    { name: 'ride-session', storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ dismissed: s.dismissed }) },
  ),
);

// Un `requested` vencido lo cierra el servidor (status expired); no se oculta por el reloj del telefono.
const isCurrent = (r: ActiveRide, dismissed: string[], now = Date.now()) =>
  OPEN.includes(r.status) || (r.status === 'completed' && !r.rated && !dismissed.includes(r.id) && now - (r.completedAt ?? 0) < RATE_WINDOW_MS);

const COLS = 'id,status,service_kind,offered_fare_cents,final_fare_cents,origin_text,destination_text,origin,destination,passenger_count,comment,driver_id,vehicle_id,created_at,expires_at,completed_at,cancel_reason,ratings(rater_id)';

export const rideKey = (uid: string | undefined) => ['ride', uid] as const;

// `dismissed` viene de AsyncStorage: hasta hidratar no se decide si un viaje terminado sigue pendiente de calificar.
export function useRideSessionHydrated(): boolean {
  return useSyncExternalStore((cb) => useRideSession.persist.onFinishHydration(cb), () => useRideSession.persist.hasHydrated());
}

// Lectura del ultimo viaje del pasajero; la comparten el hook y push.tsx (que lo lee sin observadores).
export async function fetchActiveRide(uid: string): Promise<ActiveRide | null> {
  const { data, error } = await supabase.from('rides').select(COLS).eq('passenger_id', uid).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new RideError(error);
  if (!data) return null;
  return {
    id: data.id,
    status: data.status,
    kind: data.service_kind,
    fareCents: data.offered_fare_cents,
    finalFareCents: data.final_fare_cents,
    originText: data.origin_text,
    destinationText: data.destination_text,
    origin: parsePoint(data.origin),
    destination: parsePoint(data.destination),
    passengers: data.passenger_count,
    comment: data.comment,
    driverId: data.driver_id,
    vehicleId: data.vehicle_id,
    createdAt: Date.parse(data.created_at),
    expiresAt: Date.parse(data.expires_at),
    completedAt: data.completed_at ? Date.parse(data.completed_at) : null,
    rated: data.ratings.some((x) => x.rater_id === uid),
    cancelReason: data.cancel_reason,
  };
}

// poll: solo RideSync lo pide; los demas observadores leen el cache (un temporizador por componente saturaba la red).
export function useActiveRide(poll = false) {
  const uid = useSession()?.user.id;
  const hydrated = useRideSessionHydrated();
  const dismissed = useRideSession((s) => s.dismissed);
  const q = useQuery({
    queryKey: rideKey(uid),
    enabled: !!uid,
    // Respaldo del canal: mientras haya viaje abierto se relee cada 5 s (solo en primer plano, ver RideSync).
    // Sin ninguna lectura lograda (arranque en frío sin red) también reintenta: `undefined` = nunca leído; `null` = leído y sin viaje.
    refetchInterval: poll ? (query) => (query.state.data === undefined || (query.state.data && OPEN.includes(query.state.data.status)) ? 5000 : false) : false,
    queryFn: () => fetchActiveRide(uid!),
  });
  const ride = hydrated && q.data && isCurrent(q.data, dismissed) ? q.data : null;
  // rawStatus: estado del ultimo viaje aunque ya no sea "actual" (para avisar cancelaciones/vencimientos).
  return { ride, status: (ride?.status ?? 'idle') as RideStatus, rawStatus: q.data?.status ?? null, rawReason: q.data?.cancelReason ?? null, rawId: q.data?.id ?? null, loading: (q.isPending || !hydrated) && !!uid, error: q.error, unknown: !!uid && q.data === undefined, refetch: q.refetch }; // unknown = nunca leído (null = leído y sin viaje)
}

// Relee el viaje: las pantallas navegan por el estado. Los llamadores no la esperan (`void`) para no dejar spinners colgados si la red va lenta.
export function useRefreshRide() {
  const qc = useQueryClient();
  const uid = useSession()?.user.id;
  // cancelRefetch: false para sondeos por intervalo: con red lenta cancelar la lectura en vuelo la reiniciaría siempre.
  return useCallback((cancelRefetch = true) => qc.refetchQueries({ queryKey: rideKey(uid) }, { cancelRefetch }), [qc, uid]);
}

export const placeOf = (p: LatLng | null, text: string | null): Place | null => (p ? { name: text || 'Mi ubicación', address: '', ...p } : null);

export function useOffers(rideId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['offers', rideId],
    enabled: enabled && !!rideId,
    refetchInterval: 5000,
    queryFn: () => getRideOffers(rideId!),
  });
}

export function useRidePin(rideId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ['pin', rideId], enabled: enabled && !!rideId, staleTime: Infinity, retry: 1, queryFn: () => getMyRidePin(rideId!) });
}

export type TripDriver = { name: string; rating: number; unionNumber: string; plate: string; brand: string; model: string; color: string; kind: VehicleKind };

// Mientras los datos del conductor no cargan (o fallaron) las pantallas muestran esto y siguen operativas (SOS incluido).
export const DRIVER_PLACEHOLDER: TripDriver = { name: 'Cargando conductor…', rating: 0, unionNumber: '—', plate: '—', brand: '', model: '', color: '', kind: 'taxi' };

// Datos del conductor y su vehiculo por RLS (el pasajero ve a su contraparte). Falta de algun dato = vacio, no error.
export function useTripDriver(driverId: string | null | undefined, vehicleId: string | null | undefined) {
  return useQuery({
    queryKey: ['trip-driver', driverId, vehicleId],
    enabled: !!driverId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<TripDriver> => {
      const [p, d, v] = await Promise.all([
        supabase.from('profiles').select('full_name,rating_avg').eq('id', driverId!).maybeSingle(),
        supabase.from('drivers').select('union_member_number').eq('profile_id', driverId!).maybeSingle(),
        vehicleId ? supabase.from('vehicles').select('brand,model,color,plate,kind').eq('id', vehicleId).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ]);
      const failed = p.error ?? d.error ?? v.error;
      if (failed) throw new RideError(failed); // un fallo no se cachea como "sin datos": se reintenta
      return {
        name: p.data?.full_name || 'Conductor',
        rating: p.data?.rating_avg ?? 0,
        unionNumber: d.data?.union_member_number ?? '—',
        plate: v.data?.plate ?? '—',
        brand: v.data?.brand ?? '',
        model: v.data?.model ?? '',
        color: v.data?.color ?? '',
        kind: v.data?.kind ?? 'taxi',
      };
    },
  });
}

// Se monta una sola vez (en el layout, modo pasajero): mantiene vivos los canales y refresca las consultas.
export function RideSync(): null {
  const session = useSession();
  const uid = session?.user.id;
  const registered = !!session && !session.user.is_anonymous; // booleano: el objeto session cambia en cada refresco de token
  const qc = useQueryClient();
  const { ride, rawStatus, rawReason, rawId } = useActiveRide(true);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: rideKey(uid) });
    qc.invalidateQueries({ queryKey: ['offers'] });
    qc.invalidateQueries({ queryKey: ['ride-messages'] }); // aviso 'ride_message' del conductor
  };

  // Aviso al pasajero cuando su viaje abierto termina sin el: el guarda de ruta lo lleva a inicio.
  const prev = useRef<{ id: string | null; status: RideStatus | null }>({ id: null, status: null });
  useEffect(() => {
    const p = prev.current;
    const text = p.id === rawId && p.status && OPEN.includes(p.status) ? passengerEndText(rawStatus, rawReason) : null;
    if (text) Alert.alert(text);
    prev.current = { id: rawId, status: rawStatus };
  }, [rawId, rawStatus, rawReason]);

  // Primer viaje pedido: ahora si tiene sentido pedir el permiso de avisos (ya paso el aviso de ubicacion).
  useEffect(() => {
    if (ride?.status === 'requested' && registered) askPushPermission('Te avisamos cuando un conductor te haga una oferta o llegue.');
  }, [ride?.status, registered]);

  // El respaldo por intervalo solo corre con la app en primer plano.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
    return () => sub.remove();
  }, []);

  useBroadcast(uid ? `rider:${uid}` : null, refresh, refresh);
  const tripId = ride && TRIP.includes(ride.status) ? ride.id : null;
  useBroadcast(
    tripId ? `trip:${tripId}` : null,
    (event, payload) => {
      if (event === 'pos' && typeof payload.lat === 'number' && typeof payload.lng === 'number') {
        // `at` = now() del servidor (upsert_driver_location): la edad real del punto, no la hora en que llego al telefono.
        const at = typeof payload.at === 'string' ? Date.parse(payload.at) : NaN;
        useRideSession.getState().setDriverPos({ rideId: tripId!, lat: payload.lat, lng: payload.lng, at: Number.isFinite(at) ? at : Date.now() });
      } else refresh();
    },
    refresh,
  );
  return null;
}
