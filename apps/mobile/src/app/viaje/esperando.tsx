import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, OfferCard, Text } from '@/components';
import { KIND_LABEL } from '@/demo/fare';
import { formatMoney } from '@/lib/money';
import { rideErrorMessage } from '@/lib/rideCore';
import { goToCancel, Pulse, RideMap, useHardwareBack, useNow, useRideGuard, useTripPoints } from '@/lib/rideUi';
import { acceptOffer, cancelRide, createRide } from '@/lib/rides';
import { useActiveRide, useOffers, useRefreshRide } from '@/lib/useRide';
import { useTripDraft } from '@/store/tripDraft';
import { theme } from '@/theme/theme';

export default function Esperando() {
  const insets = useSafeAreaInsets();
  const { origin, destination } = useTripPoints();
  const draftOrigin = useTripDraft((s) => s.origin);
  const draftDestination = useTripDraft((s) => s.destination);
  const { ride } = useActiveRide();
  const refreshRide = useRefreshRide();
  const ok = useRideGuard(['requested']);
  const offersQ = useOffers(ride?.id, ok);
  const now = useNow();
  const [rejected, setRejected] = useState<string[]>([]);
  useHardwareBack(goToCancel);

  const accept = useMutation({
    mutationFn: acceptOffer,
    onSuccess: () => refreshRide(), // el guarda de ruta lleva a en-camino
    onError: (e) => {
      Alert.alert('No se pudo aceptar', rideErrorMessage(e));
      offersQ.refetch();
      refreshRide();
    },
  });
  // No existe una RPC para cambiar la tarifa de un pedido abierto: se cancela y se vuelve a pedir con +1 Bs.
  const raise = useMutation({
    mutationFn: async () => {
      const from = ride?.origin ?? draftOrigin;
      const to = ride?.destination ?? draftDestination;
      if (!ride || !from || !to) throw new Error('sin coordenadas');
      await cancelRide(ride.id, 'Subir tarifa');
      await createRide({
        kind: ride.kind,
        origin: { lat: from.lat, lng: from.lng, text: ride.originText ?? origin.name },
        destination: { lat: to.lat, lng: to.lng, text: ride.destinationText ?? destination?.name ?? '' },
        fareCents: ride.fareCents + 100,
        passengers: ride.passengers,
        comment: ride.comment ?? undefined,
      });
    },
    onError: (e) => Alert.alert('No se pudo subir la tarifa', rideErrorMessage(e)),
    onSettled: () => {
      setRejected([]);
      refreshRide();
    },
  });

  if (!ok || !ride) return null;
  const kind = ride.kind;
  const offers = (offersQ.data ?? []).filter((o) => !rejected.includes(o.id) && o.expiresAt > now);
  const empty = offers.length === 0 && now - ride.createdAt > 15_000;
  const status = offers.length
    ? `${offers.length} ${offers.length === 1 ? 'oferta' : 'ofertas'} para tu ${KIND_LABEL[kind].toLowerCase()}`
    : empty
      ? 'Sin ofertas por ahora. Sube la tarifa o cancela.'
      : `Buscando ${kind === 'moto' ? 'motos' : 'taxis'} cercanos…`;

  return (
    <View style={styles.root}>
      <RideMap origin={origin} destination={destination} kind={kind} />
      <View style={[styles.panel, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        <View style={styles.head}>
          <Pulse />
          <View style={styles.flex}>
            <Text variant="title18" accessibilityRole="header" accessibilityLiveRegion="polite">
              {status}
            </Text>
            <Text variant="body14" muted>
              Tu tarifa: {formatMoney(ride.fareCents)}
            </Text>
          </View>
        </View>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {offers.map((o) => (
            <View key={o.id} style={styles.offer}>
              <Text variant="body14" muted>
                Expira en {Math.max(0, Math.ceil((o.expiresAt - now) / 1000))} s
              </Text>
              <OfferCard
                driverName={o.driverName}
                rating={o.rating}
                carModel={`${o.brand} ${o.model}`.trim()}
                carColor={o.color}
                plate={o.plate}
                unionNumber={o.unionNumber}
                priceCents={o.priceCents}
                kind={o.kind}
                ownership={o.ownership}
                badges={o.badges}
                onAccept={() => accept.mutate(o.id)}
                onReject={() => setRejected((r) => [...r, o.id])}
              />
            </View>
          ))}
        </ScrollView>
        <View style={styles.actions}>
          <Button label="Cancelar" variant="secondary" disabled={accept.isPending || raise.isPending} onPress={goToCancel} style={styles.flex} />
          <Button label="Subir +1 Bs" accessibilityLabel="Subir tarifa un boliviano" loading={raise.isPending} disabled={accept.isPending} onPress={() => raise.mutate()} style={styles.flex} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '75%',
    padding: theme.size.screenPadding,
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radii.card,
    borderTopRightRadius: theme.radii.card,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { gap: theme.spacing.sm },
  offer: { gap: theme.spacing['2xs'] },
  actions: { flexDirection: 'row', gap: theme.spacing.sm },
});
