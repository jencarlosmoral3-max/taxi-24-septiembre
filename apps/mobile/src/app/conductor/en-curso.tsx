import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMutation } from '@tanstack/react-query';
import { Camera, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button, Text } from '@/components';
import { MapScreen } from '@/components/driver/MapScreen';
import { NoMapPanel } from '@/components/driver/NoMapPanel';
import { completeRide } from '@/lib/driver';
import { remainingM } from '@/lib/driverCore';
import { confirmAction, openNavigation, useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { useRoute } from '@/lib/geo';
import { VEHICLE_NOUN } from '@/lib/labels';
import { uuidv4 } from '@/lib/rideCore';
import { triggerSos } from '@/lib/rides';
import { sosPosition, useReduceMotion } from '@/lib/rideUi';
import { useDriverAction, useDriverApplication, useDriverLocal, useDriverPhase } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

const PITCH = 60;
const ZOOM = 17;
const ARRIVED_M = 60; // a menos de esto del destino se considera llegada
const CAM_MS = 1000;
const BACK_MSG = 'Tienes un viaje en curso. Termínalo desde esta pantalla.';

const fmtKm = (km: number) => km.toFixed(1).replace('.', ',');
const fmtDist = (m: number) => (m >= 1000 ? `${fmtKm(m / 1000)} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);

export default function EnCurso() {
  const ok = useDriverPhaseGuard(['in_progress']);
  const { ride } = useDriverPhase();
  if (!ok || !ride) return null;
  if (!ride.origin || !ride.destination) return <EnCursoSinMapa rideId={ride.id} origin={ride.originText} destination={ride.destinationText} />; // sin coordenadas: no queda en blanco
  return <EnCursoView rideId={ride.id} origin={ride.origin} dropoff={{ ...ride.destination, name: ride.destinationText }} />;
}

type Pt = { lat: number; lng: number };

function EnCursoSinMapa({ rideId, origin, destination }: { rideId: string; origin: string; destination: string }) {
  const { run, busy } = useDriverAction();
  const eventId = useRef<string | null>(null);
  const sos = useMutation({
    mutationFn: async () => {
      eventId.current ??= uuidv4();
      return triggerSos({ clientEventId: eventId.current, rideId, position: await sosPosition() });
    },
  });
  useBackConfirm('Viaje en curso', BACK_MSG);
  const askSos = () =>
    Alert.alert('¿Enviar alerta de emergencia?', 'Avisaremos al sindicato.', [
      { text: 'Volver', style: 'cancel' },
      { text: 'Enviar alerta', style: 'destructive', onPress: () => { eventId.current = null; sos.reset(); sos.mutate(); } },
    ]);
  return (
    <NoMapPanel origin={origin} destination={destination}>
      {(sos.isPending || sos.isSuccess || sos.isError) && (
        <View style={styles.sos} accessibilityLiveRegion="polite">
          <Text variant="body16Medium">{sos.isPending ? 'Enviando alerta…' : sos.isSuccess ? 'Alerta enviada' : 'No se pudo enviar la alerta'}</Text>
          {sos.isError && <Button label="Reintentar alerta" variant="danger" onPress={() => sos.mutate()} />}
        </View>
      )}
      <Button label="SOS" variant="danger" accessibilityLabel="SOS, enviar alerta de emergencia" onPress={askSos} />
      <Button
        label="Finalizar viaje"
        loading={busy}
        onPress={() => confirmAction('¿Finalizar el viaje?', 'Pasarás a cobrar al pasajero.', 'Finalizar', () => run(() => completeRide(rideId)))}
      />
    </NoMapPanel>
  );
}

function EnCursoView({ rideId, origin, dropoff }: { rideId: string; origin: Pt; dropoff: Pt & { name: string } }) {
  const kind = useDriverApplication().data?.vehicle?.kind ?? 'taxi';
  const { run, busy } = useDriverAction();
  const live = useDriverLocal((s) => s.pos);
  const [bearing, setBearing] = useState(0);
  const reduce = useReduceMotion();
  const { height } = useWindowDimensions();
  const cam = useRef<CameraRef>(null);
  const eventId = useRef<string | null>(null); // una por pulsacion de SOS; reintentar con el mismo id no duplica la alerta
  const sos = useMutation({
    mutationFn: async () => {
      eventId.current ??= uuidv4();
      return triggerSos({ clientEventId: eventId.current, rideId, position: await sosPosition() });
    },
  });
  useBackConfirm('Viaje en curso', BACK_MSG);

  const route = useRoute(origin, dropoff).data; // la misma ruta (cacheada) que ve el pasajero
  const geometry = route?.geometry ?? null;
  const here: Pt = live ?? origin;
  const pos: [number, number] = [here.lng, here.lat];
  const heading = live?.heading ?? null;
  useEffect(() => {
    if (heading !== null) setBearing(heading); // eslint-disable-line react-hooks/set-state-in-effect -- el rumbo solo se conserva cuando el GPS lo da
  }, [heading]);
  // El pitch/rumbo se aplican con la ref (easeTo): las props declarativas de Camera no inclinaron el mapa en pruebas.
  useEffect(() => {
    cam.current?.easeTo({ center: pos, zoom: ZOOM, pitch: PITCH, bearing, padding: { bottom: height * 0.3 }, duration: reduce ? 0 : CAM_MS, easing: 'linear' });
  }, [pos[0], pos[1], bearing, reduce, height]); // eslint-disable-line react-hooks/exhaustive-deps

  const straight = Math.round(Math.hypot((here.lat - dropoff.lat) * 111_320, (here.lng - dropoff.lng) * 111_320 * Math.cos((here.lat * Math.PI) / 180)));
  const leftM = geometry && geometry.length > 1 ? remainingM(geometry, here) : straight;
  const arrived = leftM <= ARRIVED_M;
  const speed = route?.distanceM && route.durationS ? route.distanceM / route.durationS : null; // m/s promedio de la ruta
  const leftMin = speed ? Math.max(1, Math.ceil(leftM / speed / 60)) : null;
  // eslint-disable-next-line react-hooks/purity -- la hora de llegada depende del reloj
  const eta = leftMin ? new Date(Date.now() + leftMin * 60_000).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }) : '—';
  const spoken = arrived ? 'Llegaste al destino' : 'Rumbo al destino';
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  const askSos = () =>
    Alert.alert('¿Enviar alerta de emergencia?', 'Avisaremos al sindicato.', [
      { text: 'Volver', style: 'cancel' },
      { text: 'Enviar alerta', style: 'destructive', onPress: () => { eventId.current = null; sos.reset(); sos.mutate(); } },
    ]);

  const banner = arrived ? 'Llegaste al destino' : `Destino en ${fmtDist(leftM)}`;
  return (
    <MapScreen
      center={pos}
      zoom={ZOOM}
      pins={[{ lngLat: [dropoff.lng, dropoff.lat], kind: 'dropoff', label: `Destino: ${dropoff.name}` }]}
      route={geometry ? [pos, ...geometry] : [pos, [dropoff.lng, dropoff.lat]]}
      camera={
        <Camera
          ref={cam}
          initialViewState={{ center: pos, zoom: ZOOM, pitch: PITCH, bearing, padding: { bottom: height * 0.3 } }}
        />
      }
      mapChildren={
        <Marker lngLat={pos}>
          <View style={styles.car} accessible accessibilityLabel={`${VEHICLE_NOUN[kind].tu[0].toUpperCase()}${VEHICLE_NOUN[kind].tu.slice(1)}`}>
            <MaterialCommunityIcons name={kind === 'moto' ? 'motorbike' : 'taxi'} size={theme.size.icon} color={theme.colors.onPrimary} />
          </View>
        </Marker>
      }
      top={
        <View style={styles.banner} accessible accessibilityLabel={`${banner}, ${dropoff.name}`}>
          <MaterialCommunityIcons name={arrived ? 'flag-checkered' : 'navigation-variant'} size={theme.size.starInput} color={theme.colors.primary} />
          <View style={styles.flex}>
            <Text variant="title18">{banner}</Text>
            <Text variant="body14" muted numberOfLines={1}>
              {dropoff.name}
            </Text>
          </View>
        </View>
      }
    >
      <View style={styles.stats}>
        <Stat value={leftMin ? `${leftMin} min` : '—'} label="Restante" />
        <Stat value={`${fmtKm(leftM / 1000)} km`} label="Distancia" />
        <Stat value={eta} label="Llegada" />
      </View>
      <Text muted numberOfLines={1}>
        Destino: {dropoff.name}
      </Text>
      {(sos.isPending || sos.isSuccess || sos.isError) && (
        <View style={styles.sos} accessibilityLiveRegion="polite">
          <Text variant="body16Medium">{sos.isPending ? 'Enviando alerta…' : sos.isSuccess ? 'Alerta enviada' : 'No se pudo enviar la alerta'}</Text>
          <Text variant="body14" muted>
            {sos.isSuccess ? 'El sindicato fue avisado.' : sos.isError ? sos.error.message : 'Un momento.'}
          </Text>
          {sos.isError && <Button label="Reintentar alerta" variant="danger" onPress={() => sos.mutate()} />}
        </View>
      )}
      <View style={styles.row}>
        <Button label="Navegar" variant="secondary" style={styles.flex} onPress={() => openNavigation(dropoff.lat, dropoff.lng)} />
        <Button label="SOS" variant="danger" style={styles.flex} accessibilityLabel="SOS, enviar alerta de emergencia" onPress={askSos} />
      </View>
      <Button
        label="Finalizar viaje"
        loading={busy}
        onPress={() => confirmAction('¿Finalizar el viaje?', 'Pasarás a cobrar al pasajero.', 'Finalizar', () => run(() => completeRide(rideId)))}
      />
    </MapScreen>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="amount20">{value}</Text>
      <Text variant="body14" muted>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: theme.spacing.sm },
  flex: { flex: 1 },
  sos: { padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.danger },
  banner: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.radii.card,
    backgroundColor: theme.colors.surface,
  },
  stats: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { alignItems: 'center', flex: 1 },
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
});
