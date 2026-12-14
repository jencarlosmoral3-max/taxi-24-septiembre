import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Chip, MoneyField, Text, TextField } from '@/components';
import { KIND_LABEL, MAX_PASSENGERS, ZONE_LABEL } from '@/lib/labels';
import { useRoute } from '@/lib/geo';
import { formatKm, formatMoney } from '@/lib/money';
import { conflictIsBenign, distanceM, rideErrorMessage } from '@/lib/rideCore';
import { useRideGuard } from '@/lib/rideUi';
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
  const origin = useTripDraft((s) => s.origin);
  const destination = useTripDraft((s) => s.destination);
  const refreshRide = useRefreshRide();
  const { rawId, rawStatus } = useActiveRide();
  const ok = useRideGuard(['idle']);
  const [fare, setFare] = useState<number | null | undefined>(undefined); // undefined = aun la sugerida
  const [kind, setKind] = useState<VehicleKind>('taxi');
  const [passengers, setPassengers] = useState(1);
  const [comment, setComment] = useState('');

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

  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing.xs, paddingBottom: insets.bottom + theme.spacing.xl }]}>
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" accessibilityLabel="Volver" onPress={() => router.back()} style={styles.back}>
          <MaterialCommunityIcons name="arrow-left" size={theme.size.starInput} color={theme.colors.text} />
        </Pressable>
        <Text variant="title24" accessibilityRole="header">
          Ofrece tu tarifa
        </Text>

        <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Tipo de vehículo">
          {KINDS.map((k) => {
            const on = k.kind === kind;
            const color = on ? theme.colors.onPrimary : theme.colors.text;
            return (
              <Pressable key={k.kind} accessibilityRole="radio" accessibilityLabel={KIND_LABEL[k.kind]} accessibilityState={{ checked: on }} onPress={() => pickKind(k.kind)} style={[styles.seg, on && styles.segOn]}>
                <MaterialCommunityIcons name={k.icon} size={theme.size.icon} color={color} />
                <Text variant="body16Medium" color={color}>
                  {KIND_LABEL[k.kind]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.card}>
          <Row icon="circle-slice-8" color={theme.colors.primary} label="Origen" value={origin?.name ?? 'Punto en el mapa'} />
          <Row icon="map-marker" color={theme.colors.text} label="Destino" value={destination.name} />
        </View>

        {!!distM && (
          <Text variant="body14" muted accessibilityLabel={`Distancia aproximada ${formatKm(distM)}, duración ${Math.max(1, Math.round(durS / 60))} minutos`}>
            {formatKm(distM)} · {Math.max(1, Math.round(durS / 60))} min
          </Text>
        )}
        {quote.isError || (waiting && slow && !!origin) ? (
          <View style={styles.card}>
            <Text accessibilityRole="alert" color={theme.colors.danger}>
              {quote.isError ? rideErrorMessage(quote.error) : 'La cotización tarda demasiado. Revisa tu conexión.'}
            </Text>
            <Button label="Reintentar" variant="secondary" onPress={() => { setTries((n) => n + 1); if (route.isError || route.isLoading) route.refetch();
              else quote.refetch();
            }} />
          </View>
        ) : !q ? (
          <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Calculando tarifa sugerida" />
        ) : (
          <View style={styles.suggested}>
            <View>
              <Text muted>Sugerida</Text>
              <Text variant="body14" muted>
                Zona: {ZONE_LABEL[q.zone]}
              </Text>
            </View>
            <Text variant="amount20">{formatMoney(suggested)}</Text>
          </View>
        )}
        <MoneyField valueCents={cents} onChangeCents={setFare} error={error} />
        <View style={styles.chips}>
          {[-1, 1, 2].map((d) => (
            <Chip key={d} label={`${d > 0 ? '+' : '−'}${Math.abs(d)} Bs`} accessibilityLabel={`${d > 0 ? 'Subir' : 'Bajar'} ${Math.abs(d)} boliviano${Math.abs(d) > 1 ? 's' : ''}`} onPress={() => bump(d)} />
          ))}
        </View>

        <View style={styles.stepRow}>
          <Text variant="body16Medium">Pasajeros</Text>
          {maxPassengers === 1 ? (
            <Text variant="body16Medium">Moto: 1 pasajero</Text>
          ) : (
          <View style={styles.stepper}>
            <Chip label="−" accessibilityLabel="Un pasajero menos" disabled={passengers <= 1} onPress={() => setPassengers((p) => p - 1)} />
            <Text variant="amount20" accessibilityLiveRegion="polite" accessibilityLabel={`${passengers} ${passengers === 1 ? 'pasajero' : 'pasajeros'}`} style={styles.count}>
              {passengers}
            </Text>
            <Chip label="+" accessibilityLabel="Un pasajero más" disabled={passengers >= maxPassengers} onPress={() => setPassengers((p) => p + 1)} />
          </View>
          )}
        </View>

        <TextField label="Comentario para el conductor (opcional)" value={comment} onChangeText={setComment} maxLength={120} placeholder="Ej.: estoy en la puerta azul" />

        <View style={styles.card}>
          <Row icon="cash" color={theme.colors.success} label="Forma de pago" value="Al conductor, en efectivo o QR" />
        </View>
      </ScrollView>
      <View style={styles.cta}>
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
            if (origin && q && cents !== null && !error)
              request.mutate({ kind, origin: { ...origin, text: origin.name }, destination: { ...destination, text: destination.name }, fareCents: cents, passengers, comment: comment.trim() });
          }}
        />
      </View>
    </KeyboardAvoidingView>
    </View>
  );
}

function Row({ icon, color, label, value }: { icon: 'circle-slice-8' | 'map-marker' | 'cash'; color: string; label: string; value: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <MaterialCommunityIcons name={icon} size={theme.size.icon} color={color} />
      <View style={styles.flex}>
        <Text variant="body14" muted>
          {label}
        </Text>
        <Text variant="body16Medium" numberOfLines={1}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  scroll: { paddingHorizontal: theme.size.screenPadding, gap: theme.spacing.md, paddingBottom: theme.spacing.xl },
  back: { width: theme.size.touchMin, height: theme.size.touchMin, justifyContent: 'center' },
  flex: { flex: 1 },
  card: { gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  suggested: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  segment: { flexDirection: 'row', backgroundColor: theme.colors.surface, borderRadius: theme.radii.pill, padding: theme.spacing['2xs'] },
  seg: { flex: 1, minHeight: theme.size.touchMin, flexDirection: 'row', gap: theme.spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radii.pill },
  segOn: { backgroundColor: theme.colors.primary },
  chips: { flexDirection: 'row', gap: theme.spacing.xs },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  count: { minWidth: theme.spacing.xl, textAlign: 'center' },
  cta: { gap: theme.spacing.xs, paddingHorizontal: theme.size.screenPadding, paddingTop: theme.spacing.xs },
});
