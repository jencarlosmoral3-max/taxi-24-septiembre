// Piezas compartidas de las pantallas del viaje del pasajero (mapa, guarda de ruta, compartir, SOS). RideMap y useReduceMotion tambien los usa el conductor.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Camera, GeoJSONSource, Layer, Marker, type LngLat } from '@maplibre/maplibre-react-native';
import * as Location from 'expo-location';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { useMutation, useMutationState } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert, Animated, BackHandler, Linking, Share, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button, Text, VyroMap } from '@/components';
import { socioTag } from '@/lib/driverCore';
import { esDemo } from '@/lib/demo';
import { useRoute } from '@/lib/geo';
import { KIND_LABEL, VEHICLE_NOUN, type VehicleKind } from '@/lib/labels';
import { distanceM, rideErrorMessage, uuidv4 } from '@/lib/rideCore';
import { triggerSos } from '@/lib/rides';
import { stopSharing, TOO_MANY_SHARES, tripLink } from '@/lib/tripShare';
import { placeOf, useActiveRide, type RideStatus, type TripDriver } from '@/lib/useRide';
import { useReduceMotion } from '@/lib/useReduceMotion';
import { useTripDraft, type Place } from '@/store/tripDraft';
import { theme } from '@/theme/theme';

// Si no hay origen en el borrador (p. ej. recarga de la app), las pantallas del viaje usan el centro de Santa Cruz de la Sierra en vez de quedar en blanco.
export { useReduceMotion }; // vive en su archivo para que los componentes lo usen sin ciclo con este
const FALLBACK_ORIGIN: Place = { name: 'Mi ubicación', address: 'Santa Cruz de la Sierra', lat: -17.7833, lng: -63.1821 };
// Origen y destino del viaje: los del viaje (servidor) si existen; si no, el borrador local.
export function useTripPoints(): { origin: Place; destination: Place | undefined } {
  const { ride } = useActiveRide();
  const draftOrigin = useTripDraft((s) => s.origin);
  const draftDestination = useTripDraft((s) => s.destination);
  return {
    origin: placeOf(ride?.origin ?? null, ride?.originText ?? null) ?? draftOrigin ?? FALLBACK_ORIGIN,
    destination: placeOf(ride?.destination ?? null, ride?.destinationText ?? null) ?? draftDestination ?? undefined,
  };
}

export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

// Atrás de hardware: ejecuta onBack en lugar de salir de la pantalla. Tambien desactiva el gesto de atras de iOS.
export function useHardwareBack(onBack: () => void) {
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ gestureEnabled: false }), [navigation]);
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => sub.remove();
    }, [onBack]),
  );
}

const carText = (d: TripDriver) => `${KIND_LABEL[d.kind]} ${[d.brand, d.model, d.color].filter(Boolean).join(' ')}`.trim();

// Comparte los datos del viaje (conductor, vehiculo, placa, nº interno, destino) y, si se pudo crear, el link en vivo; sin red va solo el texto.
export async function shareTrip(driver: TripDriver, destination: string, rideId?: string, puedeAbrir: () => boolean = () => true) {
  const text = `Voy en ${carText(driver)}, placa ${driver.plate}, ${socioTag(driver.unionNumber)}. Conductor: ${driver.name}. Destino: ${destination}.\nViaje por Vyro, Sindicato 24 de Septiembre.`;
  const link = rideId ? await tripLink(rideId) : null;
  if (!puedeAbrir()) return; // mientras se creaba el link se abrió el SOS o se salió de la pantalla
  if (link === TOO_MANY_SHARES && rideId) {
    return Alert.alert('Demasiados enlaces activos', 'Ya compartiste este viaje con muchos enlaces. Deja de compartir para cerrarlos y vuelve a compartir.', [
      { text: 'Dejar de compartir', style: 'destructive', onPress: () => void stopSharing(rideId) },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }
  const message = link ? `${text}\nSigue el viaje en vivo: ${link}\nQuien tenga este enlace ve la ubicación del taxi hasta que termine el viaje.` : text;
  Share.share({ message }).catch(() => Alert.alert('No se pudo compartir', 'Inténtalo de nuevo.'));
}

// Botón "Compartir viaje": un solo toque a la vez y estado de carga mientras se crea el link (tope de 3 s). La hoja del sistema no se abre si el SOS está abierto.
export function useShareTrip(rideId: string | undefined, sosOpen: boolean) {
  const [sharing, setSharing] = useState(false);
  const busy = useRef(false);
  const vivo = useRef(true);
  const sos = useRef(sosOpen);
  useEffect(() => {
    sos.current = sosOpen;
  }, [sosOpen]);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);
  const share = useCallback(
    async (driver: TripDriver, destination: string) => {
      if (busy.current) return;
      busy.current = true;
      setSharing(true);
      try {
        await shareTrip(driver, destination, rideId, () => vivo.current && !sos.current);
      } finally {
        busy.current = false;
        if (vivo.current) setSharing(false);
      }
    },
    [rideId],
  );
  return { sharing, share };
}

// Ubicacion real del dispositivo para el SOS: sin pedir permiso (no se interrumpe una emergencia) y sin esperar mas de ~3 s.
export async function sosPosition(): Promise<{ lat: number; lng: number } | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const p =
      (await Location.getLastKnownPositionAsync()) ??
      (await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), new Promise<null>((r) => setTimeout(() => r(null), 2500))]));
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch {
    return null;
  }
}

// Abre WhatsApp con el aviso de SOS ya escrito: el pasajero debe tocar enviar (no hay envio automatico gratis).
export async function sosWhatsApp(phone: string, driver: TripDriver) {
  if (esDemo()) return Alert.alert('Modo demo', 'En la app real esto abre WhatsApp con el aviso para tu contacto.'); // el contacto guardado puede ser real
  const pos = await Promise.race([sosPosition(), new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
  const where = pos ? `https://maps.google.com/?q=${pos.lat.toFixed(5)},${pos.lng.toFixed(5)}` : 'Ubicación no disponible';
  const text = `SOS: necesito ayuda. Voy en ${carText(driver)}, placa ${driver.plate}, ${socioTag(driver.unionNumber)}, conductor ${driver.name}. Mi ubicación: ${where}`;
  Linking.openURL(`https://wa.me/591${phone}?text=${encodeURIComponent(text)}`).catch(() => Alert.alert('No se pudo abrir WhatsApp', 'Llama directamente a tu contacto.'));
}

// Envio del SOS. El resultado vive en la cache de mutaciones (key ['sos']), no en la pantalla: si el viaje pasa de en-camino a en-curso
// la nueva pantalla lo sigue mostrando y permite reintentar. El id del evento es de modulo: reintentar con el mismo id no duplica la alerta.
let sosEventId: string | null = null;
export type SosView = { isPending: boolean; isError: boolean; isSuccess: boolean; data: boolean | undefined; error: unknown; mutate: () => void };

export function useSosSend(rideId: string | undefined) {
  const m = useMutation({
    mutationKey: ['sos'],
    mutationFn: async (rid: string | undefined) => {
      sosEventId ??= uuidv4();
      const position = await sosPosition();
      await triggerSos({ clientEventId: sosEventId, rideId: rid, position });
      return position !== null; // si la alerta llevo ubicacion
    },
  });
  const all = useMutationState({
    filters: { mutationKey: ['sos'] },
    select: (x) => ({ status: x.state.status, data: x.state.data as boolean | undefined, error: x.state.error as unknown, rid: x.state.variables as string | undefined }),
  });
  const last = all[all.length - 1];
  const mine = last && last.rid === rideId ? last : undefined;
  const send: SosView = {
    isPending: mine?.status === 'pending',
    isError: mine?.status === 'error',
    isSuccess: mine?.status === 'success',
    data: mine?.data,
    error: mine?.error,
    mutate: () => m.mutate(rideId),
  };
  const start = () => {
    sosEventId = null;
    m.mutate(rideId);
  };
  return { send, start };
}

// En demo no se marca el numero real de emergencias.
export const DEMO_SOS = 'Modo demo: no se avisó a nadie. En una emergencia real marca 110 desde tu teléfono.';
const call110 = () => (esDemo() ? Alert.alert('Modo demo', 'En la app real esto llama al 110.') : Linking.openURL('tel:110').catch(() => {}));

// Contenido del dialogo de SOS una vez enviado: sin ubicacion se dice y se ofrece llamar primero.
export function SosSent({ send, contact, driver, onClose }: { send: SosView; contact: { name: string; phone: string } | null; driver: TripDriver; onClose: () => void }) {
  const noPosition = send.isSuccess && send.data === false;
  const callButton = <Button label="Llamar al 110" variant="danger" onPress={call110} />;
  return (
    <>
      <Text variant="title20" accessibilityRole="header" accessibilityLiveRegion="polite">
        {send.isError ? 'No se pudo enviar la alerta' : send.isPending ? 'Enviando alerta…' : esDemo() ? 'Alerta simulada' : 'Alerta enviada'}
      </Text>
      {send.isError ? (
        <Text accessibilityRole="alert">{rideErrorMessage(send.error)} Llama al 110.</Text>
      ) : send.isPending ? (
        <Text muted>{esDemo() ? 'Simulando la alerta…' : 'Avisando al sindicato…'}</Text>
      ) : esDemo() ? (
        <Text muted>{DEMO_SOS}</Text>
      ) : noPosition ? (
        <Text accessibilityRole="alert">Avisamos al sindicato, pero no pudimos obtener tu ubicación. Llama al 110 si es urgente.</Text>
      ) : (
        <Text muted>Avisamos al sindicato con tu ubicación. Si es una emergencia, llama al 110.</Text>
      )}
      {noPosition && callButton}
      {send.isError && <Button label="Reintentar" onPress={() => send.mutate()} />}
      {!noPosition && callButton}
      {contact && <Button label={`Avisar a ${contact.name} por WhatsApp`} onPress={() => sosWhatsApp(contact.phone, driver)} />}
      <Button label="Cerrar" variant="secondary" onPress={onClose} />
    </>
  );
}

export function SosConfirm({ onSend, onCancel }: { onSend: () => void; onCancel: () => void }) {
  return (
    <>
      <Text variant="title20" accessibilityRole="header">
        ¿Pedir ayuda?
      </Text>
      <Text muted>Avisará al sindicato con tu ubicación.</Text>
      <Button label="Enviar alerta" variant="danger" onPress={onSend} />
      <Button label="Cancelar" variant="secondary" onPress={onCancel} />
    </>
  );
}

export function useGoToCancel() {
  const router = useRouter();
  return useCallback(() => router.navigate('/viaje/cancelar'), [router]);
}

export function routeFor(s: RideStatus) {
  if (s === 'requested') return '/viaje/esperando';
  if (s === 'assigned' || s === 'driver_arrived') return '/viaje/en-camino';
  if (s === 'in_progress') return '/viaje/en-curso';
  if (s === 'completed') return '/viaje/fin';
  return null; // idle y estados terminales: inicio
}

// La pantalla solo vale en ciertos estados; si el viaje esta en otro, navega a su pantalla (o a inicio).
// Las acciones de las pantallas solo cambian el estado: esta es la unica navegacion entre pasos.
export function useRideGuard(allowed: RideStatus[]): boolean {
  const { status, loading } = useActiveRide();
  const router = useRouter();
  const ok = allowed.includes(status);
  // useFocusEffect: corre al enfocar y al cambiar el estado estando enfocada (sin redirigir si no es la pantalla activa).
  useFocusEffect(
    useCallback(() => {
      if (ok || loading) return; // cargando: aun no se sabe si hay viaje
      const to = routeFor(status);
      if (to) router.replace(to);
      else router.dismissTo('/');
    }, [ok, loading, status, router]),
  );
  return ok;
}

const MARKER_R = Math.max(theme.size.touchMin * 0.75, theme.size.starInput, theme.size.icon) / 2; // el marcador mas grande (taxi)

const lngLat = (p: { lat: number; lng: number }): LngLat => [p.lng, p.lat];

type MapProps = { origin: Place; destination?: Place; driver?: { lat: number; lng: number }; route?: boolean | LngLat[]; panel?: number; kind?: VehicleKind };

// Mapa de fondo de las pantallas del viaje: marcadores propio / conductor / destino y ruta recta opcional.
export function RideMap({ origin, destination, driver, route, panel = 0.5, kind = 'taxi' }: MapProps) {
  const { height } = useWindowDimensions();
  const topInset = useSafeAreaInsets().top;
  const roadQ = useRoute(route === true ? origin : null, route === true ? destination : null);
  const road = roadQ.data?.geometry; // recta mientras carga o si falla; un array ya trae su geometria
  const straightFailed = route === true && !road && (roadQ.isError || (roadQ.isSuccess && !roadQ.data?.geometry));
  // La camara solo reencuadra al aparecer el conductor o si se aleja >300 m de donde se encuadro: no en cada latido.
  const [framed, setFramed] = useState(driver);
  if (driver && (!framed || distanceM(driver, framed) > 300)) setFramed(driver);
  const pts = [origin, destination, framed].filter((p): p is { lat: number; lng: number } => !!p);
  const bounds = pts.length > 1
    ? ([Math.min(...pts.map((p) => p.lng)), Math.min(...pts.map((p) => p.lat)), Math.max(...pts.map((p) => p.lng)), Math.max(...pts.map((p) => p.lat))] as [number, number, number, number])
    : null;
  const pad = theme.size.screenPadding * 2;
  const top = (panel ? pad * 2 : pad) + topInset;
  // El marcador se centra en el punto: el margen inferior suma su radio para que la hoja no lo tape a medias.
  // Con la franja visible chica, top + bottom deja siempre al menos `touchMin` de alto libre.
  const bottom = Math.max(0, Math.min(height * panel + MARKER_R, height - top - theme.size.touchMin));
  return (
    <VyroMap style={StyleSheet.absoluteFill}>
      <Camera
        key={`${framed ? framed.lat : ''}${framed ? framed.lng : ''}${panel}`}
        initialViewState={
          bounds
            ? { bounds, padding: { top, left: pad, right: pad, bottom } }
            : { center: lngLat(origin), zoom: 15, padding: { top: 0, left: 0, right: 0, bottom } }
        }
      />
      {route && destination && (
        <GeoJSONSource
          id="ruta"
          data={{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: Array.isArray(route) ? route : (road ?? [lngLat(origin), lngLat(destination)]) } }}
        >
          {/* Sin line-dasharray la linea es continua ([1, 0] no pinta en nativo). Nativo no restablece props quitadas: key/id distintos al cambiar. */}
          <Layer
            key={straightFailed ? 'recta' : 'continua'}
            id={straightFailed ? 'ruta-recta' : 'ruta-linea'}
            type="line"
            paint={straightFailed ? { 'line-color': theme.colors.primary, 'line-width': theme.spacing['2xs'], 'line-dasharray': [2, 2] } : { 'line-color': theme.colors.primary, 'line-width': theme.spacing['2xs'] }}
          />
        </GeoJSONSource>
      )}
      <Marker lngLat={lngLat(origin)}>
        <View style={styles.dot} accessible accessibilityLabel="Punto de recogida" />
      </Marker>
      {destination && (
        <Marker lngLat={lngLat(destination)}>
          <View accessible accessibilityLabel="Destino">
            <MaterialCommunityIcons name="map-marker" size={theme.size.starInput} color={theme.colors.text} />
          </View>
        </Marker>
      )}
      {driver && (
        <Marker lngLat={lngLat(driver)}>
          <View style={styles.car} accessible accessibilityLabel={`${VEHICLE_NOUN[kind].tu[0].toUpperCase()}${VEHICLE_NOUN[kind].tu.slice(1)}`}>
            <MaterialCommunityIcons name={kind === 'moto' ? 'motorbike' : 'taxi'} size={theme.size.icon} color={theme.colors.onPrimary} />
          </View>
        </Marker>
      )}
    </VyroMap>
  );
}

// Indicador de busqueda: punto con pulso; estatico si el sistema pide reducir movimiento.
export function Pulse() {
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1400, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduce, v]);
  return (
    <View style={styles.pulseBox} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {!reduce && (
        <Animated.View
          style={[
            styles.ring,
            { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] }) }] },
          ]}
        />
      )}
      <View style={styles.core} />
    </View>
  );
}

const styles = StyleSheet.create({
  dot: {
    width: theme.size.icon,
    height: theme.size.icon,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary,
    borderWidth: 3,
    borderColor: theme.colors.text,
  },
  car: {
    width: theme.size.touchMin * 0.75,
    height: theme.size.touchMin * 0.75,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary,
    borderWidth: 3,
    borderColor: theme.colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseBox: { width: theme.size.touchMin, height: theme.size.touchMin, alignItems: 'center', justifyContent: 'center' },
  core: { width: theme.size.dot * 1.5, height: theme.size.dot * 1.5, borderRadius: theme.radii.pill, backgroundColor: theme.colors.primary },
  ring: { position: 'absolute', width: theme.size.dot * 1.5, height: theme.size.dot * 1.5, borderRadius: theme.radii.pill, backgroundColor: theme.colors.primary },
});
