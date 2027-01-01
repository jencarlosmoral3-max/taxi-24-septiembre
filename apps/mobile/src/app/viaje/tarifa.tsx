import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, FareStepper, MapSheet, RoundButton, StepButton, Text, TextField } from '@/components';
import { KIND_LABEL, MAX_PASSENGERS, ZONE_LABEL } from '@/lib/labels';
import { useRoute } from '@/lib/geo';
import { formatKm, formatMoney } from '@/lib/money';
import { conflictIsBenign, distanceM, rideErrorMessage } from '@/lib/rideCore';
import { hapticSoft } from '@/lib/haptics';
import { RideMap, useRideGuard, useTripPoints } from '@/lib/rideUi';
import { createRide, quoteFare, type VehicleKind } from '@/lib/rides';
import { useActiveRide, useRefreshRide } from '@/lib/useRide';
import { useTripDraft } from '@/store/tripDraft';
import { theme } from '@/theme/theme';

const KINDS: { kind: VehicleKind; icon: 'car' | 'motorbike' }[] = [
  { kind: 'taxi', icon: 'car' },
  { kind: 'moto', icon: 'motorbike' },
];

export default function Tarifa() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const points = useTripPoints(); // solo para el mapa de fondo: con origen perdido cae al centro de la ciudad
  const origin = useTripDraft((s) => s.origin);
  const destination = useTripDraft((s) => s.destination);
  const refreshRide = useRefreshRide();
  const { rawId, rawStatus } = useActiveRide();
  const ok = useRideGuard(['idle']);
  const [fare, setFare] = useState<number | null | undefined>(undefined); // undefined = aun la sugerida
  const [kind, setKind] = useState<VehicleKind>('taxi');
  const [passengers, setPassengers] = useState(1);
  const [comment, setComment] = useState('');
  const [commenting, setCommenting] = useState(false); // el comentario es opcional: va plegado hasta que se toca

  // Distancia y duracion de la ruta por calles; si la ruta falla se usa la recta x1,3 a 25 km/h (solo para cotizar).
  // shortcut: el servidor valida el minimo y la zona; la distancia es del cliente. Si hace falta, recalcular en el servidor.
  const route = useRoute(origin, destination);
  const straight = origin && destination ? distanceM(origin, destination) * 1.3 : 0;
  const distM = route.data?.distanceM ?? straight;
  const durS = route.data?.durationS ?? straight / (25 / 3.6);
  const routeSettled = !!origin && !route.isLoading;
  const quote = useQuery({
    queryKey: ['quote', kind, origin?.lat, origin?.lng, destination?.lat, destination?.lng, Math.round(distM), Math.round(durS)],
    enabled: routeSettled && !!destination,
    retry: false,
    queryFn: () => quoteFare({ kind, origin: origin!, destination: destination!, distanceM: distM, durationS: durS }),
  });
  // Sin respuesta de cotizacion en 15 s: error con "Reintentar" en vez de un spinner infinito.
  const [slow, setSlow] = useState(false);
  const [tries, setTries] = useState(0);
  const waiting = !quote.data && !quote.isError;
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setSlow(true), 15_000);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [waiting, tries, kind]);
  const request = useMutation({
    mutationFn: createRide,
    onSettled: () => void refreshRide(), // el guarda de ruta lleva a esperando (o a la pantalla del viaje abierto); sin esperar: con red lenta el boton no queda en carga
  });
  // Creado el viaje el boton sigue inactivo (un doble toque no manda otro create_ride) y se relee hasta verlo: el polling solo corre si ya hay viaje en cache.
  const created = request.isSuccess;
  useEffect(() => {
    if (!created) return;
    const t = setInterval(() => void refreshRide(false), 3000);
    return () => clearInterval(t);
  }, [created, refreshRide]);
  // El viaje creado ya venció o se canceló cuando por fin se relee: la guarda deja la pantalla en idle y RideSync no avisa (nunca lo vio abierto).
  const { reset } = request;
  const closed = created && rawId === request.data && conflictIsBenign(rawStatus);
  useEffect(() => {
    if (!closed) return;
    reset();
    Alert.alert('Tu pedido ya no está activo', 'Venció o se canceló. Puedes pedir de nuevo.');
  }, [closed, reset]);

  if (!destination) return <Redirect href="/" />;
  if (!ok) return null;

  const maxPassengers = MAX_PASSENGERS[kind];
  const q = quote.data;
  const minCents = q?.minFareCents ?? 0;
  const suggested = q?.fareCents ?? 0;
  const cents = fare === undefined ? (q ? suggested : null) : fare;
  const error = !q ? undefined : cents === null ? 'Ingresa tu tarifa.' : cents < minCents ? `El mínimo del sindicato es ${formatMoney(minCents)}.` : undefined;
  const pickKind = (k: VehicleKind) => {
    if (k === kind) return;
    setKind(k);
    setFare(undefined); // vuelve a la sugerida del nuevo tipo
    setPassengers((p) => Math.min(p, MAX_PASSENGERS[k]));
  };
  const bump = (bs: number) => setFare(Math.max(0, (cents ?? suggested) + bs * 100));

  const dist = !!distM && (
    <View style={styles.dist} accessible accessibilityLabel={`Distancia aproximada ${formatKm(distM)}, duración ${Math.max(1, Math.round(durS / 60))} minutos`}>
      <Text variant="body14" muted>{formatKm(distM)}</Text>
      <Text variant="body14" muted>{Math.max(1, Math.round(durS / 60))} min</Text>
    </View>
  );

  return (
    <View style={styles.root}>
      <RideMap origin={points.origin} destination={destination} route routeColor={theme.colors.text} panel={0.75} kind={kind} hasBack />
      <View pointerEvents="box-none" style={[styles.back, { top: insets.top + theme.spacing.sm }]}>
        <RoundButton icon="arrow-left" label="Volver" onPress={() => router.back()} />
      </View>
      <MapSheet
        avoidKeyboard
        footer={
          <>
            {!origin && (
              <Text variant="body14" muted accessibilityLiveRegion="polite">
                Falta tu punto de recogida. Vuelve al inicio y fíjalo.
              </Text>
            )}
            {request.isError && (
              <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger}>
                {rideErrorMessage(request.error)}
              </Text>
            )}
            <Button
              label="Buscar conductor"
              loading={request.isPending || created}
              disabled={!!error || !origin || !q || cents === null}
              onPress={() => {
                if (origin && q && cents !== null && !error) {
                  hapticSoft();
                  request.mutate({ kind, origin: { ...origin, text: origin.name }, destination: { ...destination, text: destination.name }, fareCents: cents, passengers, comment: comment.trim() });
                }
              }}
            />
          </>
        }
      >
        <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Tipo de vehículo">
          {KINDS.map((k) => {
            const on = k.kind === kind;
            const color = on ? theme.colors.onPrimary : theme.colors.text;
            return (
              <Pressable key={k.kind} accessibilityRole="radio" accessibilityLabel={KIND_LABEL[k.kind]} accessibilityState={{ checked: on }} onPress={() => pickKind(k.kind)} style={[styles.seg, on && styles.segOn]}>
                <MaterialCommunityIcons name={k.icon} size={theme.size.icon} color={color} />
                <Text variant="body16Medium" color={color} maxFontSizeMultiplier={1.3}>
                  {KIND_LABEL[k.kind]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.trip}>
          <View style={styles.rail} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <View style={styles.railDot} />
            <View style={styles.railLine} />
            <MaterialCommunityIcons name="map-marker" size={theme.size.icon - 6} color={theme.colors.text} />
          </View>
          <View style={styles.flex}>
            <Place label="Origen" value={origin?.name ?? 'Punto en el mapa'} />
            <Place label="Destino" value={destination.name} />
          </View>
          {dist}
        </View>

        <View style={styles.fare}>
          <Text variant="body14" muted accessibilityRole="header" style={styles.center}>Tu tarifa</Text>
          <FareStepper valueCents={cents} onChangeCents={setFare} onBump={bump} error={error} />
          {quote.isError || (waiting && slow && !!origin) ? (
            <>
              <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger} style={styles.center}>
                {quote.isError ? rideErrorMessage(quote.error) : 'La cotización tarda demasiado. Revisa tu conexión.'}
              </Text>
              <Button label="Reintentar" variant="secondary" onPress={() => { setTries((n) => n + 1); if (route.isError || route.isLoading) route.refetch();
                else quote.refetch();
              }} />
            </>
          ) : !q ? (
            <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Calculando tarifa sugerida" />
          ) : error ? (
            <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger} style={styles.center}>{error}</Text>
          ) : (
            <Text variant="body14" muted style={styles.center}>
              Sugerida: {formatMoney(suggested)} · Zona: {ZONE_LABEL[q.zone]}
            </Text>
          )}
        </View>

        <View style={styles.stepRow}>
          <Text variant="body16Medium">Pasajeros</Text>
          {maxPassengers === 1 ? (
            <Text variant="body16Medium">Moto: 1 pasajero</Text>
          ) : (
            <View style={styles.stepper}>
              <StepButton bare icon="minus" label="Un pasajero menos" disabled={passengers <= 1} onPress={() => setPassengers((p) => p - 1)} />
              <Text variant="amount20" accessibilityLiveRegion="polite" accessibilityLabel={`${passengers} ${passengers === 1 ? 'pasajero' : 'pasajeros'}`} style={styles.count}>
                {passengers}
              </Text>
              <StepButton bare icon="plus" label="Un pasajero más" disabled={passengers >= maxPassengers} onPress={() => setPassengers((p) => p + 1)} />
            </View>
          )}
        </View>

        {commenting || comment ? (
          <TextField label="Comentario para el conductor (opcional)" value={comment} onChangeText={setComment} maxLength={120} placeholder="Ej.: estoy en la puerta azul" autoFocus={!comment} />
        ) : (
          <Button label="Añadir comentario para el conductor" variant="text" onPress={() => setCommenting(true)} style={styles.addComment} />
        )}

        <View style={styles.pay} accessible accessibilityLabel="Forma de pago: al conductor, en efectivo o QR">
          <MaterialCommunityIcons name="cash" size={theme.size.icon} color={theme.colors.textMuted} />
          <Text variant="body14" muted>Pago al conductor, en efectivo o QR</Text>
        </View>
      </MapSheet>
    </View>
  );
}

function Place({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.place}>
      <Text variant="body16Medium" numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  back: { position: 'absolute', left: theme.spacing.sm },
  center: { textAlign: 'center' },
  segment: { flexDirection: 'row', gap: theme.spacing['2xs'], padding: theme.spacing['2xs'], borderRadius: theme.radii.card, backgroundColor: theme.colors.surface2 },
  seg: { flex: 1, minHeight: theme.size.touchMin, flexDirection: 'row', gap: theme.spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radii.input },
  segOn: { backgroundColor: theme.colors.primary },
  trip: { flexDirection: 'row', alignItems: 'stretch', gap: theme.spacing.sm },
  rail: { alignItems: 'center', paddingVertical: theme.spacing.xs },
  railDot: { width: 10, height: 10, borderRadius: theme.radii.pill, backgroundColor: theme.colors.primary },
  railLine: { flex: 1, width: 2, marginVertical: theme.spacing['2xs'] - 1, backgroundColor: theme.colors.border },
  place: { minHeight: theme.size.touchMin / 2 + theme.spacing.xs, justifyContent: 'center' },
  dist: { alignSelf: 'center', alignItems: 'flex-end' },
  fare: { gap: theme.spacing['2xs'] },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing['2xs'] },
  count: { minWidth: theme.spacing.xl, textAlign: 'center' },
  addComment: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  pay: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
});
