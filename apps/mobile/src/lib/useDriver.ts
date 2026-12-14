// Estado del conductor: TanStack Query sobre RPC/tablas (RLS) + Broadcast privado driver:{uid}. Los eventos solo avisan
// "algo cambio": la verdad se relee de la base (un evento perdido no deja el estado viejo). Misma idea que useRide.ts.
import type { Enums } from '@vyro/db-types';
import { focusManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, AppState, Linking, PermissionsAndroid, Platform, Vibration } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import { create } from 'zustand';

import { useSession } from './auth';
import { getMyDriverApplication, getNearbyRequests, setDriverLocation } from './driver';
import { flushPayments, usePrefetchMyQr } from './qr';
import { isPaymentMethod } from './qrCore';
import { applicationState, heartbeatFailure, locationIntervalMs, offerExpiresAtLocal, offerRemainingMs, summarizeEarnings, type EarnedRide, type NearbyRequest } from './driverCore';
import { esDemo } from './demo';
import { useBroadcast } from './realtime';
import { RideError, conflictOutcome, driverEndText, rideErrorCode, rideErrorMessage, parsePoint, type LatLng } from './rideCore';
import { supabase } from './supabase';
import { alertDriverError } from './unionContact';
import { useRideSession, useRideSessionHydrated } from './useRide';

export type DriverPhase = 'idle' | 'incoming' | 'waiting' | 'assigned' | 'driver_arrived' | 'in_progress' | 'completed';
type RideStatus = Enums<'ride_status'>;

// En linea = intencion local (no persiste: al reabrir la app el conductor vuelve a "fuera de linea"). `ignored` = pedidos descartados.
// 'off' = servicios de ubicacion apagados; 'nosignal' = encendidos pero sin posiciones.
export type GpsLost = 'off' | 'nosignal' | null;
let watchFailed = false; // el watch en primer plano fallo: el aviso se mantiene hasta que llegue una posicion
export type DriverPos = LatLng & { heading: number | null };
type Local = { background: boolean; setBackground: (v: boolean) => void; gpsFailing: boolean; setGpsFailing: (v: boolean) => void; gpsLost: GpsLost; setGpsLost: (v: GpsLost) => void; posAt: number; cancelNoticeAt: number | null; cancelNoticeText: string; setCancelNotice: (text: string | null) => void; online: boolean; setOnline: (on: boolean) => void; ignored: string[]; ignore: (id: string) => void; pos: DriverPos | null; setPos: (p: DriverPos) => void; wipe: () => void };
export const useDriverLocal = create<Local>((set) => ({
  background: false, // servicio en primer plano de Android activo: la ubicacion sigue con la app en segundo plano
  setBackground: (background) => set({ background }),
  gpsFailing: false, // 3 latidos seguidos sin llegar al servidor
  setGpsFailing: (gpsFailing) => set({ gpsFailing }),
  gpsLost: null, // sin posiciones del GPS por mas de 60 s
  setGpsLost: (gpsLost) => set({ gpsLost }),
  cancelNoticeAt: null, // el viaje termino sin el conductor (cancelo el pasajero o lo cerro el sindicato): hora del aviso en el home (se oculta a los 10 s)
  cancelNoticeText: '',
  setCancelNotice: (text) => set({ cancelNoticeAt: text ? Date.now() : null, cancelNoticeText: text ?? '' }),
  pos: null, // ultima posicion del telefono (la usa el mapa del viaje)
  posAt: 0,
  setPos: (pos) => {
    watchFailed = false;
    set({ pos, posAt: Date.now(), gpsLost: null });
  },
  online: false,
  setOnline: (online) => set(online ? { online } : { online, ignored: [] }),
  ignored: [],
  ignore: (id) => set((s) => ({ ignored: [...s.ignored, id].slice(-50) })),
  wipe: () => set({ background: false, online: false, ignored: [], pos: null, posAt: 0, gpsFailing: false, gpsLost: null, cancelNoticeAt: null, cancelNoticeText: '' }),
}));

export const driverAppKey = (uid: string | undefined) => ['driver-app', uid] as const;

export function useDriverApplication() {
  const uid = useSession()?.user.id;
  return useQuery({
    queryKey: driverAppKey(uid),
    enabled: !!uid,
    // La aprobacion/rechazo tambien llegan por push; el polling queda de respaldo: mientras esta en revision se relee cada 10 s (solo en primer plano, ver DriverSync).
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? 10_000 : false),
    queryFn: getMyDriverApplication,
  });
}

export function useApplicationState() {
  const q = useDriverApplication();
  return { ...q, state: q.data !== undefined ? applicationState(q.data) : null };
}

export type DriverRide = {
  id: string;
  status: RideStatus;
  passengerId: string;
  originText: string;
  destinationText: string;
  origin: LatLng | null;
  destination: LatLng | null;
  fareCents: number; // lo que se cobra: la oferta aceptada (final) o, mientras tanto, la ofrecida
  completedAt: number | null;
  cancelReason: string | null; // código fijo de un cierre (admin_closed, auto_closed) o texto libre de una cancelación
  paymentDeclared: boolean; // el servidor ya tiene el cobro declarado (rides.payment_method)
};
const OPEN: RideStatus[] = ['assigned', 'driver_arrived', 'in_progress'];
const RATE_WINDOW_MS = 30 * 60_000;
const RIDE_COLS = 'id,status,passenger_id,origin,destination,origin_text,destination_text,offered_fare_cents,final_fare_cents,completed_at,cancel_reason,payment_method';
const isCurrent = (r: DriverRide, dismissed: string[], now = Date.now()) =>
  OPEN.includes(r.status) || (r.status === 'completed' && !dismissed.includes(r.id) && now - (r.completedAt ?? 0) < RATE_WINDOW_MS);
export const driverRideKey = (uid: string | undefined) => ['driver-ride', uid] as const;

// poll: solo DriverSync lo pide; los demas observadores leen el cache.
export function useDriverRide(poll = false) {
  const uid = useSession()?.user.id;
  const storeHydrated = useRideSessionHydrated();
  const [hydrationTimedOut, setHydrationTimedOut] = useState(false);
  useEffect(() => {
    if (storeHydrated) return;
    const t = setTimeout(() => setHydrationTimedOut(true), 3000); // un almacenamiento que no responde no deja el home en un spinner infinito
    return () => clearTimeout(t);
  }, [storeHydrated]);
  const hydrated = storeHydrated || hydrationTimedOut;
  const dismissed = useRideSession((s) => s.dismissed);
  const q = useQuery({
    queryKey: driverRideKey(uid),
    enabled: !!uid,
    refetchInterval: poll ? (query) => (query.state.data && OPEN.includes(query.state.data.status) ? 5000 : false) : false, // respaldo del canal
    queryFn: async (): Promise<DriverRide | null> => {
      // Primero el viaje abierto (un viaje creado antes pero asignado despues no se pierde); si no hay, el ultimo terminado para el cobro.
      const mine = () => supabase.from('rides').select(RIDE_COLS).eq('driver_id', uid!);
      const open = await mine().in('status', OPEN).order('assigned_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      if (open.error) throw new RideError(open.error);
      const last = open.data ? open : await mine().order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (last.error) throw new RideError(last.error);
      const data = last.data;
      if (!data) return null;
      return {
        id: data.id,
        status: data.status,
        passengerId: data.passenger_id,
        originText: data.origin_text || 'Recogida',
        destinationText: data.destination_text || 'Destino',
        origin: parsePoint(data.origin),
        destination: parsePoint(data.destination),
        fareCents: data.final_fare_cents ?? data.offered_fare_cents,
        completedAt: data.completed_at ? Date.parse(data.completed_at) : null,
        cancelReason: data.cancel_reason,
        paymentDeclared: data.payment_method != null,
      };
    },
  });
  const d = q.data;
  const ride = hydrated && d && isCurrent(d, dismissed) ? d : null;
  return { ride, rawStatus: d?.status ?? null, rawReason: d?.cancelReason ?? null, rawId: d?.id ?? null, loading: (q.isPending || !hydrated) && !!uid, error: q.error, failed: q.isError && d === undefined, refetch: q.refetch, fetching: q.isFetching };
}

export function usePassenger(passengerId: string | undefined) {
  return useQuery({
    queryKey: ['driver-passenger', passengerId],
    enabled: !!passengerId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('full_name,rating_avg').eq('id', passengerId!).maybeSingle();
      if (error) throw new RideError(error);
      return { name: data?.full_name || 'Pasajero', rating: data?.rating_avg ?? 0 };
    },
  });
}

const offerSeen = new Map<string, number>(); // oferta -> hora local en que se vio por primera vez
export type MyOffer = { id: string; rideId: string; priceCents: number; expiresAt: number };
export function useMyOffer() {
  const uid = useSession()?.user.id;
  const [now, setNow] = useState(Date.now);
  const approved = useApplicationState().state === 'approved';
  const online = useDriverLocal((s) => s.online);
  const q = useQuery({
    queryKey: ['driver-offer', uid],
    enabled: !!uid && approved,
    refetchInterval: (query) => (online || query.state.data ? 5000 : false), // solo en linea o con una oferta pendiente

    queryFn: async (): Promise<MyOffer | null> => {
      const { data, error } = await supabase.from('ride_offers').select('id,ride_id,price_cents,created_at,expires_at').eq('driver_id', uid!).eq('status', 'active').order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw new RideError(error);
      if (!data) return null;
      // Vigencia con el reloj del servidor: (expires_at - created_at) menos lo transcurrido localmente desde que se vio. expiresAt queda en hora local.
      const nowLocal = Date.now();
      const seen = offerSeen.get(data.id) ?? nowLocal;
      offerSeen.set(data.id, seen);
      if (offerSeen.size > 50) offerSeen.delete(offerSeen.keys().next().value!);
      const left = offerRemainingMs(Date.parse(data.created_at), Date.parse(data.expires_at), seen, nowLocal);
      const expiresAt = offerExpiresAtLocal(left, nowLocal);
      return expiresAt === null ? null : { id: data.id, rideId: data.ride_id, priceCents: data.price_cents, expiresAt };
    },
  });
  const offer = q.data && q.data.expiresAt > now ? q.data : null;
  const expiresAt = q.data?.expiresAt;
  useEffect(() => {
    // Una oferta vencida sigue 'active' en la base: el reloj la oculta.
    if (!expiresAt || expiresAt <= Date.now()) return;
    const t = setTimeout(() => setNow(Date.now()), expiresAt - Date.now() + 50);
    return () => clearTimeout(t);
  }, [expiresAt]);
  return { offer, loading: q.isPending && !!uid && approved };
}

export const nearbyKey = (uid: string | undefined) => ['driver-nearby', uid] as const;

export function useNearbyRequests(enabled: boolean) {
  const uid = useSession()?.user.id;
  return useQuery({ queryKey: nearbyKey(uid), enabled: enabled && !!uid, refetchInterval: 5000, retry: 1, queryFn: getNearbyRequests });
}

export type PhaseInfo = { phase: DriverPhase; request: NearbyRequest | null; requestAt: number; ride: DriverRide | null; offer: MyOffer | null; loading: boolean; rideFailed: boolean; rideError: unknown; refetchRide: () => void; rideFetching: boolean; connectionLost: boolean };
let vibratedFor: string | null = null; // un pedido nuevo vibra una sola vez, aunque varias pantallas usen la fase
const CONNECTION_LOST_MS = 10_000;

// La fase manda: viaje (o cobro pendiente) > oferta esperando > pedido entrante > inactivo.
export function useDriverPhase(): PhaseInfo {
  const { ride, loading: rideLoading, failed: rideFailed, error: rideError, refetch, fetching } = useDriverRide();
  const { offer: liveOffer, loading: offerLoading } = useMyOffer();
  const appLoading = useDriverApplication().isLoading;
  const online = useDriverLocal((s) => s.online);
  const ignored = useDriverLocal((s) => s.ignored);
  const offer = liveOffer;
  const nearby = useNearbyRequests(online && !ride && !offer);
  // Se sigue mostrando el pedido que el conductor esta leyendo mientras siga en la lista (no salta al mas nuevo).
  const [shownId, setShownId] = useState<string | null>(null);
  const open = online && !ride && !offer ? (nearby.data ?? []).filter((r) => !ignored.includes(r.rideId)) : [];
  const request = open.find((r) => r.rideId === shownId) ?? open[0] ?? null;
  if ((request?.rideId ?? null) !== shownId) setShownId(request?.rideId ?? null);
  const requestId = request?.rideId ?? null;
  useEffect(() => {
    if (!requestId || requestId === vibratedFor) return;
    vibratedFor = requestId;
    useDriverLocal.getState().setCancelNotice(null);
    if (AppState.currentState === 'active') Vibration.vibrate([0, 400, 200, 400]);
  }, [requestId]);
  const gpsFailing = useDriverLocal((s) => s.gpsFailing);
  const gpsLost = useDriverLocal((s) => s.gpsLost);
  // Un solo fallo de consulta no cuenta: hacen falta 2 seguidos y 10 s sin una respuesta buena.
  const pollsFailing = nearby.isError && nearby.errorUpdateCount >= 2 && nearby.errorUpdatedAt - nearby.dataUpdatedAt >= CONNECTION_LOST_MS;
  const connectionLost = online && (pollsFailing || gpsFailing || gpsLost !== null);
  usePrefetchMyQr(!!ride && ride.status !== 'completed'); // el QR ya está en memoria cuando termina el viaje
  const phase: DriverPhase = ride ? ride.status === 'completed' ? 'completed' : (ride.status as DriverPhase) : offer ? 'waiting' : request ? 'incoming' : 'idle';
  return { phase, request, requestAt: nearby.dataUpdatedAt, ride, offer, loading: rideLoading || offerLoading || appLoading, rideFailed, rideError, refetchRide: () => void refetch(), rideFetching: fetching, connectionLost };
}

export const earningsKey = (uid: string | undefined) => ['driver-earnings', uid] as const;

// Viajes completados de los ultimos 30 dias (+1 de margen por la zona horaria) con solo columnas legibles por RLS; `days` (7 o 30) se filtra en el cliente.
export function useEarnings(days = 7) {
  const uid = useSession()?.user.id;
  const q = useQuery({
    queryKey: earningsKey(uid),
    enabled: !!uid,
    queryFn: async (): Promise<EarnedRide[]> => {
      const since = new Date(Date.now() - 31 * 86_400_000).toISOString();
      // shortcut: hasta 1000 viajes en 31 días; pasar a un RPC que sume en el servidor si un conductor supera ~30 viajes/día
      const { data, error } = await supabase.from('rides').select('id,origin_text,destination_text,final_fare_cents,completed_at,payment_method').eq('driver_id', uid!).eq('status', 'completed').gte('completed_at', since).order('completed_at', { ascending: false }).limit(1000);
      if (error) throw new RideError(error);
      return data.map((r) => ({ id: r.id, from: r.origin_text || 'Recogida', to: r.destination_text || 'Destino', cents: r.final_fare_cents ?? 0, at: Date.parse(r.completed_at!), method: isPaymentMethod(r.payment_method) ? r.payment_method : null }));
    },
  });
  const { refetch } = q;
  // Cobros declarados sin red: se reenvían al abrir Ganancias y se relee el desglose si salió alguno.
  useEffect(() => {
    if (!uid) return;
    void flushPayments().then((sent) => { if (sent) void refetch(); });
  }, [uid, refetch]);
  // eslint-disable-next-line react-hooks/purity -- el resumen depende del dia actual
  const summary = q.data ? summarizeEarnings(q.data, Date.now(), days) : null;
  return { summary, loading: q.isPending, error: q.error, refetch: q.refetch };
}

const confirmDialog = (title: string, message: string, ok: string, cancel: string) =>
  new Promise<boolean>((res) =>
    Alert.alert(title, message, [{ text: cancel, style: 'cancel', onPress: () => res(false) }, { text: ok, onPress: () => res(true) }], { onDismiss: () => res(false) }),
  );

// Enciende el GPS del telefono. Android: dialogo del sistema (no abre ajustes); si no hay dialogo o se rechaza y sigue apagado, abre los ajustes.
// iOS: abre los ajustes. true = quedo encendido.
export async function enableLocationServices(): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      await Location.enableNetworkProviderAsync();
    } catch {
      /* sin dialogo o rechazado: se revisa abajo */
    }
    if (await Location.hasServicesEnabledAsync()) return true;
  }
  void Linking.openSettings();
  return false;
}

// Permiso de ubicacion con explicacion previa y salida a los ajustes si fue denegado para siempre. false = el conductor desistio.
async function ensureLocationPermission(): Promise<boolean> {
  let perm = await Location.getForegroundPermissionsAsync();
  if (perm.granted) return true;
  if (!perm.canAskAgain) {
    if (await confirmDialog('Ubicación desactivada', 'Vyro necesita tu ubicación para mostrarte pedidos cercanos. Actívala en los ajustes del teléfono.', 'Abrir ajustes', 'Ahora no')) void Linking.openSettings();
    return false;
  }
  if (!(await confirmDialog('Tu ubicación', 'Vyro usa tu ubicación para mostrarte pedidos cercanos y para que el pasajero vea dónde estás.', 'Continuar', 'Ahora no'))) return false;
  perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) throw new RideError({ message: 'location_denied' });
  return true;
}

const BATTERY_TIP_KEY = 'driver-battery-tip-seen';
export async function showBatteryTipOnce(): Promise<void> {
  if (esDemo()) return; // no marcar como visto el consejo del conductor real
  try {
    if (await AsyncStorage.getItem(BATTERY_TIP_KEY)) return;
    await AsyncStorage.setItem(BATTERY_TIP_KEY, '1');
    Alert.alert('Consejo', 'Para recibir pedidos con la pantalla apagada, desactiva el ahorro de batería para Vyro.', [{ text: 'Entendido', style: 'cancel' }, { text: 'Abrir ajustes', onPress: () => void Linking.openSettings() }]);
  } catch {
    /* es solo un consejo */
  }
}

const LAST_KNOWN_MAX_AGE_MS = 120_000;
// Ponerse en linea: permiso + GPS + posicion + RPC (valida documentos vigentes). Lanza RideError; solo entonces cambia el estado.
// Devuelve false si el conductor desistio en una explicacion (sin error que mostrar).
export async function goOnline(): Promise<boolean> {
  const demo = esDemo();
  let pos: LatLng;
  try {
    if (!(await ensureLocationPermission())) return false;
    if (!(await Location.hasServicesEnabledAsync())) {
      // Android ya muestra su propio dialogo del sistema; iOS necesita la explicacion antes de abrir los ajustes.
      if (Platform.OS !== 'android' && !(await confirmDialog('Activa la ubicación del teléfono', 'Para recibir pedidos, el GPS del teléfono debe estar encendido.', 'Activar', 'Ahora no'))) return false;
      if (!(await enableLocationServices()) || !(await Location.hasServicesEnabledAsync())) return false;
    }
    await ensureNotificationPermission();
    // GPS frio puede tardar mucho: 10 s y se usa la ultima posicion conocida (si no es vieja).
    const fix = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
    const p = fix ?? (await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS }));
    if (!p || (!fix && Date.now() - p.timestamp > LAST_KNOWN_MAX_AGE_MS)) throw new RideError({ message: 'location_unavailable' });
    pos = { lat: p.coords.latitude, lng: p.coords.longitude };
  } catch (e) {
    throw e instanceof RideError ? e : new RideError({ message: 'location_unavailable' });
  }
  if (esDemo() !== demo) return false; // la demo cambio durante los permisos/GPS: no mandar la ubicacion al cliente equivocado
  await setDriverLocation({ pos, online: true });
  lastPos = pos;
  useDriverLocal.getState().setOnline(true);
  return true;
}

let lastPos: LatLng | null = null; // ultima posicion enviada: sirve para avisar "fuera de linea"
// Reenvia la ultima posicion (p. ej. tras driver_offline). false = no habia posicion o fallo.
export const heartbeatNow = (): Promise<boolean> => (lastPos ? setDriverLocation({ pos: lastPos, online: true }).then(() => true, () => false) : Promise.resolve(false));
// Cierre de sesion en linea: avisa fuera de linea sin esperar mas de `ms`. Mejor esfuerzo.
export const goOfflineNow = (ms = 3000): Promise<void> =>
  lastPos ? Promise.race([sendOffline(lastPos), new Promise<void>((r) => setTimeout(r, ms))]) : Promise.resolve();
// Aviso "fuera de linea": espera (max 3 s) un latido en vuelo para que no llegue despues y deje al conductor en linea.
const sendOffline = async (pos: LatLng): Promise<void> => {
  const demo = esDemo();
  await Promise.race([inflight, new Promise<void>((r) => setTimeout(r, 3000))]);
  if (esDemo() !== demo) return; // la demo se cerro durante la espera: no mandar al servidor real
  await setDriverLocation({ pos, online: false }).catch(() => {});
};

// --- Ubicacion en segundo plano (solo Android): servicio en primer plano con una tarea de expo-task-manager. Corre con el permiso "en uso":
// Android lo trata como "en uso" mientras el servicio se haya iniciado con la app visible, asi que no hace falta "todo el tiempo". ---
const TASK = 'vyro-driver-location';
let fails = 0; // latidos seguidos sin llegar al servidor
let taskInRide = false;
let stopped = true; // nadie pidio rastreo en este contexto JS: una tarea restaurada por el sistema (crash, actualizacion, reinicio) se detiene sola
let appliedRide: boolean | null = null; // opciones con las que corre el servicio (null = no iniciado por esta sesion)

// Un latido al servidor (lo usan la tarea y el respaldo en primer plano). Cuenta fallos, sin lanzar.
let inflight: Promise<void> = Promise.resolve(); // ultimo latido en curso
const report = (pos: LatLng, heading: number | null, speed: number | null, inRide: boolean): Promise<void> => (inflight = reportNow(pos, heading, speed, inRide));
async function reportNow(pos: LatLng, heading: number | null, speed: number | null, inRide: boolean): Promise<void> {
  lastPos = pos;
  try {
    await setDriverLocation({ pos, heading, speed, online: true });
    fails = 0;
    if (useDriverLocal.getState().gpsFailing) useDriverLocal.getState().setGpsFailing(false);
  } catch (e) {
    const code = rideErrorCode(e);
    const what = heartbeatFailure(code ?? undefined, inRide);
    if (what === 'offline') {
      stopBackgroundLocation();
      useDriverLocal.getState().setOnline(false);
      try {
        if (e instanceof RideError) alertDriverError('Saliste de línea', e);
        else Alert.alert('Saliste de línea', 'No pudimos mantenerte en línea.');
      } catch {
        /* sin pantalla (tarea en segundo plano) */
      }
    } else if (what === 'count' && ++fails >= 3) useDriverLocal.getState().setGpsFailing(true);
  }
}

// Registrada al importar este modulo (lo importa _layout), asi tambien existe cuando Android arranca la app solo para la tarea.
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error || !data) return;
  if (stopped) {
    void Location.stopLocationUpdatesAsync(TASK).catch(() => {}); // restaurada sin que nadie la pidiera: no envia nada
    return;
  }
  const c = data.locations?.at(-1)?.coords; // Android puede juntar varios fixes: basta el ultimo
  if (!c) return;
  const pos = { lat: c.latitude, lng: c.longitude };
  useDriverLocal.getState().setPos({ ...pos, heading: c.heading != null && c.heading >= 0 ? c.heading : null });
  await report(pos, c.heading, c.speed, taskInRide);
});

// Solo con la app activa: iniciar el servicio en segundo plano lanza ForegroundServiceStartNotAllowedException. Reiniciar con otro intervalo es volver a llamar.
// true = el servicio corre (con estas opciones o las anteriores si el reinicio fallo).
// Las llamadas nativas de inicio/parada se serializan para que no se mezclen.
let chain: Promise<unknown> = Promise.resolve();
const serial = <T,>(fn: () => Promise<T>): Promise<T> => (chain = chain.then(fn, fn)) as Promise<T>;
const startBackgroundLocation = (inRide: boolean): Promise<boolean> => serial(() => startNow(inRide));
async function startNow(inRide: boolean): Promise<boolean> {
  stopped = false;
  taskInRide = inRide;
  try {
    if (appliedRide === inRide && (await Location.hasStartedLocationUpdatesAsync(TASK))) return true;
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: locationIntervalMs(inRide),
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      foregroundService: { notificationTitle: 'Vyro en línea', notificationBody: 'Compartiendo tu ubicación con el sindicato y el pasajero', killServiceOnDestroy: true },
    });
    if (stopped) { // se pidio parar mientras arrancaba
      await Location.stopLocationUpdatesAsync(TASK).catch(() => {});
      return false;
    }
    appliedRide = inRide;
    return true;
  } catch {
    return await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false); // si ya corria, un reinicio fallido no la mata
  }
}
export function stopBackgroundLocation(): Promise<void> {
  stopped = true; // sincrono: un arranque en curso lo ve y se cancela
  return serial(stopNow);
}
async function stopNow(): Promise<void> {
  stopped = true;
  appliedRide = null;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
  } catch {
    /* ya detenida */
  }
}

let notifAsked = false; // se explica y se pide una vez por sesion
// Android 13+: sin el permiso de notificaciones el servicio corre pero sin aviso visible. Se explica antes de pedirlo.
async function ensureNotificationPermission(): Promise<void> {
  try {
    const perm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (Platform.OS !== 'android' || Platform.Version < 33 || notifAsked || (await PermissionsAndroid.check(perm))) return;
    notifAsked = true;
    await new Promise<void>((res) => Alert.alert('Aviso de Vyro', 'Mientras estés en línea verás un aviso fijo de Vyro: así el pasajero te sigue viendo aunque uses Google Maps o apagues la pantalla.', [{ text: 'Continuar', onPress: () => res() }], { cancelable: false }));
    await PermissionsAndroid.request(perm);
  } catch {
    /* sin aviso el servicio igual corre */
  }
}

async function markWatchFailed() {
  watchFailed = true;
  const on = await Location.hasServicesEnabledAsync().catch(() => true);
  if (watchFailed) useDriverLocal.getState().setGpsLost(on ? 'nosignal' : 'off');
}

// Se monta una sola vez (en el layout, modo conductor): canal driver:{uid}, ubicacion en primer plano y refresco de consultas.
export function DriverSync(): null {
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const online = useDriverLocal((s) => s.online);
  const { ride, rawStatus, rawReason, rawId } = useDriverRide(true);
  const approved = useApplicationState().state === 'approved';
  const inRide = !!ride && OPEN.includes(ride.status);
  const refresh = () => {
    for (const k of [driverRideKey(uid), ['driver-offer', uid], nearbyKey(uid), driverAppKey(uid), ['ride-messages']]) qc.invalidateQueries({ queryKey: k });
  };

  const prev = useRef<{ id: string | null; status: RideStatus | null }>({ id: null, status: null });
  useEffect(() => {
    const p = prev.current;
    const text = p.id === rawId && p.status && OPEN.includes(p.status) ? driverEndText(rawStatus, rawReason) : null;
    if (text) useDriverLocal.getState().setCancelNotice(text);
    else if (rawId && rawId !== p.id && rawStatus && OPEN.includes(rawStatus)) useDriverLocal.getState().setCancelNotice(null); // otro viaje asignado
    prev.current = { id: rawId, status: rawStatus };
  }, [rawId, rawStatus, rawReason]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
    return () => sub.remove();
  }, []);

  useBroadcast(uid && approved ? `driver:${uid}` : null, refresh, refresh); // el canal driver:{uid} solo lo autoriza la base a conductores aprobados

  const background = useDriverLocal((s) => s.background);
  const tracking = online || inRide;

  // Pantalla encendida mientras esta en linea o con viaje: un telefono dormido no recibe pedidos a tiempo.
  useEffect(() => {
    if (!tracking) return;
    activateKeepAwakeAsync('driver-online').catch(() => {});
    return () => void deactivateKeepAwake('driver-online').catch(() => {});
  }, [tracking]);

  // Android: el servicio es la unica fuente (sirve tambien con la app abierta). Nunca se (re)inicia fuera de 'active': si cambia el intervalo/precision
  // (viaje) en segundo plano, queda pendiente y se aplica al volver a primer plano.
  useEffect(() => {
    if (Platform.OS !== 'android' || !tracking) return;
    let alive = true;
    const apply = async () => {
      if (!alive || AppState.currentState !== 'active') return;
      const ok = await startBackgroundLocation(inRide);
      if (alive) useDriverLocal.getState().setBackground(ok); // sin servicio: respaldo en primer plano
    };
    void apply();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void apply());
    return () => {
      alive = false;
      sub.remove();
    };
  }, [tracking, inRide]);
  useEffect(() => {
    if (!tracking) {
      void stopBackgroundLocation(); // tambien en arranque en frio: un servicio de una sesion anterior no debe seguir enviando
      return;
    }
    return () => {
      void stopBackgroundLocation();
      useDriverLocal.getState().setBackground(false);
    };
  }, [tracking]);
  // Termino el viaje y ya no esta en linea: el servidor podria seguir en linea (el aviso de fuera de linea fue rechazado con viaje activo). Sirve para ambas fuentes.
  useEffect(() => {
    if (!inRide) return;
    const demo = esDemo();
    return () => {
      if (esDemo() !== demo) return; // cierre de sesion de la demo: la bandera ya cambio, iria al servidor real
      if (lastPos && !useDriverLocal.getState().online) void sendOffline(lastPos);
    };
  }, [inRide]);

  // Sin posiciones del GPS por mas de 60 s: aviso persistente. En iOS un telefono quieto no emite, asi que ahi solo cuenta el GPS apagado.
  useEffect(() => {
    if (!tracking) {
      watchFailed = false;
      useDriverLocal.getState().setGpsLost(null);
      return;
    }
    let alive = true;
    let since = Date.now(); // desde cuando se espera una posicion (arranque o vuelta a primer plano)
    const check = async () => {
      const { posAt, setGpsLost } = useDriverLocal.getState();
      if (AppState.currentState !== 'active' || watchFailed) return;
      if (Date.now() - Math.max(posAt, since) < 60_000) return setGpsLost(null);
      const on = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!alive || watchFailed) return;
      setGpsLost(!on ? 'off' : Platform.OS === 'android' ? 'nosignal' : null);
    };
    const timer = setInterval(() => void check(), 10_000);
    const app = AppState.addEventListener('change', (st) => st === 'active' && (since = Date.now()));
    return () => {
      alive = false;
      watchFailed = false;
      clearInterval(timer);
      app.remove();
    };
  }, [tracking]);

  // Respaldo en primer plano (iOS, o Android si el servicio no arranco): watch + latido; al pasar a segundo plano se detiene.
  useEffect(() => {
    if (!tracking || background) {
      useDriverLocal.getState().setGpsFailing(false);
      return;
    }
    const every = locationIntervalMs(inRide);
    let sub: Location.LocationSubscription | undefined;
    let gone = false;
    let gen = 0; // un start() async viejo se quita solo si ya hubo stop()/otro start()
    let sentAt = 0;
    fails = 0;
    let heading: number | null = null;
    let speed: number | null = null;
    const send = () => {
      if (!lastPos) return;
      sentAt = Date.now();
      void report(lastPos, heading, speed, inRide);
    };
    const start = async () => {
      const my = ++gen;
      try {
        if (!(await Location.getForegroundPermissionsAsync()).granted) return void markWatchFailed();
        const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: every, distanceInterval: 0 }, ({ coords }) => {
          lastPos = { lat: coords.latitude, lng: coords.longitude };
          heading = coords.heading;
          speed = coords.speed;
          useDriverLocal.getState().setPos({ ...lastPos, heading: coords.heading != null && coords.heading >= 0 ? coords.heading : null });
          if (Date.now() - sentAt >= every) send();
        });
        if (gone || my !== gen) s.remove();
        else sub = s;
      } catch {
        void markWatchFailed(); // sin GPS no hay latido
      }
    };
    const stop = () => {
      gen++;
      sub?.remove();
      sub = undefined;
    };
    start();
    // Respaldo: si el GPS no emite (quieto, iOS), igual se reenvia la ultima posicion cada `every` ms.
    // Se revisa a mitad de periodo para que la fluctuacion del reloj no salte un ciclo; sin envios en segundo plano (posicion vieja).
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      if (Date.now() - sentAt >= every) send();
    }, every / 2);
    const app = AppState.addEventListener('change', (st) => {
      stop();
      if (st === 'active') start();
    });
    return () => {
      gone = true;
      clearInterval(timer);
      app.remove();
      stop();
    };
  }, [tracking, background, inRide]);

  // Fuera de linea (o salir del modo conductor): avisar al servidor. Con viaje activo el servidor lo rechaza (driver_busy) y se ignora.
  useEffect(() => {
    if (!online) return;
    const demo = esDemo();
    return () => {
      if (esDemo() !== demo) return; // cierre de sesion de la demo: la bandera ya cambio, iria al servidor real
      if (lastPos) void sendOffline(lastPos);
    };
  }, [online]);

  // Al desmontar (cambio de modo, cierre de sesion) el estado local queda en blanco. Va despues del aviso "fuera de linea".
  useEffect(
    () => () => {
      useDriverLocal.getState().wipe();
      lastPos = null;
    },
    [],
  );
  return null;
}

// Posicion actual del telefono (una lectura; se usa para trazar la ruta a recoger). Sin permiso o sin GPS: null.
export function useMyPosition(): LatLng | null {
  const q = useQuery({
    queryKey: ['driver-my-pos'],
    staleTime: 30_000,
    retry: false,
    queryFn: async (): Promise<LatLng | null> => {
      if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
      const p = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
      return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
    },
  });
  return q.data ?? null;
}

// Ejecuta una accion del viaje: avisa el error en español y siempre relee el viaje (la pantalla navega por el estado de la base).
// opts.to: estado en que deja el viaje la accion; si tuvo exito se escribe ya en el cache (salvo 'completed') para que el boton no vuelva a activarse sobre datos viejos.
export function useDriverAction() {
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false); // ref: dos toques seguidos no se cuelan antes de que React pinte `busy`
  const run = async <T,>(fn: () => Promise<T>, opts: { silent?: boolean; to?: RideStatus; rideId?: string } = {}): Promise<T | undefined> => {
    if (inflight.current) return undefined;
    inflight.current = true;
    setBusy(true);
    let reread = false;
    try {
      const out = await fn();
      const { to } = opts;
      // 'completed' no se escribe: final_fare_cents nace en complete_ride y el cobro mostraría la tarifa ofrecida en vez de la aceptada hasta la relectura.
      if (to && to !== 'completed') qc.setQueryData<DriverRide | null>(driverRideKey(uid), (r) => (r && (!opts.rideId || r.id === opts.rideId) ? { ...r, status: to } : r)); // solo el viaje que se accionó
      return out;
    } catch (e) {
      if (!opts.silent) {
        if (rideErrorCode(e) !== 'invalid_transition') Alert.alert('No se pudo completar', rideErrorMessage(e));
        else {
          // El viaje ya cambio: la relectura mueve la pantalla; solo se calla si quedo cerrado o como se pedia (en curso o relectura fallida: se avisa).
          reread = true;
          void qc.refetchQueries({ queryKey: driverRideKey(uid) }).then(() => {
            const failed = qc.getQueryState(driverRideKey(uid))?.status === 'error';
            const cur = qc.getQueryData<DriverRide | null>(driverRideKey(uid));
            const out = conflictOutcome(cur, opts.rideId, opts.to, failed);
            if (out === 'cancelled') useDriverLocal.getState().setCancelNotice(driverEndText(cur?.status, cur?.cancelReason) ?? 'El pasajero canceló el viaje.');
            else if (out === 'warn') Alert.alert('No se pudo completar', rideErrorMessage(e));
          });
        }
      }
      return undefined;
    } finally {
      inflight.current = false;
      setBusy(false);
      if (!reread) void qc.refetchQueries({ queryKey: driverRideKey(uid) }); // sin esperar: con red lenta el boton no queda en carga
      qc.invalidateQueries({ queryKey: earningsKey(uid) });
    }
  };
  return { run, busy };
}
