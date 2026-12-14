import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, RatingStars, Text } from '@/components';
import { QuickMessages } from '@/components/QuickMessages';
import { socioTag } from '@/lib/driverCore';
import { VEHICLE_NOUN } from '@/lib/labels';
import { distanceM, rideErrorMessage, staleMinutes } from '@/lib/rideCore';
import { RideMap, SosConfirm, SosSent, useGoToCancel, useHardwareBack, useRideGuard, useShareTrip, useSosSend, useTripPoints } from '@/lib/rideUi';
import { getRideContact } from '@/lib/rides';
import { useActiveRide, useRideSession, useRidePin, useTripDriver, DRIVER_PLACEHOLDER } from '@/lib/useRide';
import { useTrustedContact } from '@/lib/useTrustedContact';
import { stopSharing, useSharedLink } from '@/lib/tripShare';
import { theme } from '@/theme/theme';

const PANEL_MAX = 0.75; // fraccion maxima de la pantalla que ocupa la hoja; el mapa reserva lo mismo

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function EnCamino() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { origin, destination } = useTripPoints();
  const { ride } = useActiveRide();
  const shared = useSharedLink(ride?.id);
  const ok = useRideGuard(['assigned', 'driver_arrived']);
  const driverQ = useTripDriver(ride?.driverId, ride?.vehicleId);
  const driver = driverQ.data ?? DRIVER_PLACEHOLDER;
  const pinQ = useRidePin(ride?.id, ok);
  const pin = pinQ.data;
  const driverPos = useRideSession((s) => s.driverPos);
  const call = useMutation({
    mutationFn: () => getRideContact(ride!.id),
    onSuccess: (c) => {
      const digits = c?.phone?.replace(/\D/g, '');
      if (!digits) return Alert.alert('Sin teléfono', 'El conductor no tiene un teléfono disponible.');
      Linking.openURL(`tel:+${digits.length === 8 ? '591' : ''}${digits}`).catch(() => Alert.alert('No se pudo llamar', 'Inténtalo de nuevo.'));
    },
    onError: (e) => Alert.alert('No se pudo llamar', rideErrorMessage(e)),
  });
  const [sos, setSos] = useState<'closed' | 'confirm' | 'sent'>('closed');
  const { send, start: startSos } = useSosSend(ride?.id);
  const { sharing, share } = useShareTrip(ride?.id, sos !== 'closed');
  const { contact } = useTrustedContact();
  const goToCancel = useGoToCancel();
  useHardwareBack(sos === 'closed' ? goToCancel : () => setSos('closed'));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  if (!ok || !ride) return null;
  const kind = ride.kind;
  const arrived = ride.status === 'driver_arrived';
  const pos = driverPos?.rideId === ride.id ? driverPos : undefined;
  const away = pos ? distanceM(pos, origin) : null;
  const awayText = away === null ? 'Tu conductor va en camino' : away < 1000 ? `Tu conductor está a ${Math.max(50, Math.round(away / 50) * 50)} m` : `Tu conductor está a ${(away / 1000).toFixed(1).replace('.', ',')} km`;
  const stale = pos ? staleMinutes(pos.at, now) : null; // sin ubicacion en segundo plano: el punto puede ser viejo
  const name = driverQ.isError ? 'Conductor' : driver.name;
  const car = [driver.brand, driver.model, driver.color].filter(Boolean).join(' ');

  return (
    <View style={styles.root}>
      <RideMap origin={origin} driver={pos} panel={PANEL_MAX} kind={kind} />
      <View style={[styles.panel, { maxHeight: height * PANEL_MAX, paddingBottom: insets.bottom + theme.spacing.md }]}>
        {arrived ? (
          <View style={styles.banner} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${cap(VEHICLE_NOUN[kind].tu)} llegó. Placa ${driver.plate}`}>
            <MaterialCommunityIcons name="check-circle" size={theme.size.starInput} color={theme.colors.text} />
            <Text variant="title20">{cap(VEHICLE_NOUN[kind].tu)} llegó</Text>
          </View>
        ) : (
          <Text variant="title20" accessibilityRole="header" accessibilityLiveRegion="polite">
            {awayText}
          </Text>
        )}
        {stale !== null && !arrived && (
          <Text variant="body14" muted accessibilityLiveRegion="polite">
            Ubicación de hace {stale} min
          </Text>
        )}

        {/* El encabezado (llego / distancia) queda fijo; el resto se desplaza en pantallas bajas (360x640). */}
        <ScrollView style={styles.flexShrink} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.plateBox} accessible accessibilityLabel={`Placa ${driver.plate}. ${car}`}>
          <Text variant="body14" muted>
            Placa
          </Text>
          <Text variant="amount32" maxFontSizeMultiplier={1.3} style={styles.plate}>
            {driver.plate}
          </Text>
          <Text variant="body16Medium">
            {car}
          </Text>
        </View>

        {pinQ.isLoading && (
          <View style={styles.pinBox} accessibilityLiveRegion="polite">
            <ActivityIndicator color={theme.colors.primary} />
            <Text variant="body14" muted>
              Cargando tu PIN de abordaje…
            </Text>
          </View>
        )}

        {pin && (
          <View style={styles.pinBox} accessible accessibilityLabel={`Tu PIN de abordaje: ${pin.split('').join(', ')}. Díctaselo al conductor; sin PIN no puede iniciar el viaje.`}>
            <Text variant="body14" muted>
              Tu PIN de abordaje
            </Text>
            <Text variant="amount32" maxFontSizeMultiplier={1.3}>
              {pin.split('').join(' ')}
            </Text>
            <Text variant="body14" muted style={styles.center}>
              Díctaselo al conductor; sin PIN no puede iniciar el viaje.
            </Text>
          </View>
        )}

        {pinQ.isError && (
          <View style={styles.pinBox}>
            <Text variant="body14" accessibilityRole="alert">
              No pudimos cargar tu PIN de abordaje.
            </Text>
            <Button label="Reintentar" variant="secondary" loading={pinQ.isFetching} onPress={() => pinQ.refetch()} />
          </View>
        )}

        <View style={styles.driver}>
          <View style={styles.flex}>
            <Text variant="body16Medium">{name}</Text>
            <Text variant="body14" muted>
              {socioTag(driver.unionNumber)}
            </Text>
          </View>
          {driverQ.data && <RatingStars value={driver.rating} />}
        </View>

        {driverQ.isError && (
          <View style={styles.pinBox}>
            <Text variant="body14" accessibilityRole="alert">
              No pudimos cargar los datos de tu conductor.
            </Text>
            <Button label="Reintentar" variant="secondary" loading={driverQ.isFetching} onPress={() => driverQ.refetch()} />
          </View>
        )}

        <QuickMessages role="passenger" rideId={ride.id} />
        <Button label="Compartir viaje" variant="secondary" loading={sharing} disabled={!driverQ.data} onPress={() => share(driver, destination?.name ?? 'Sin destino')} />
        {shared && <Button label="Dejar de compartir" variant="secondary" onPress={() => stopSharing(ride.id)} />}
        </ScrollView>

        {/* Pie fijo: el SOS y las acciones nunca dependen del scroll ni de los mensajes. */}
        {arrived && <Button label="SOS" variant="danger" accessibilityLabel="SOS, pedir ayuda" onPress={() => setSos('confirm')} />}
        <View style={styles.actions}>
          <Button label="Cancelar" variant="secondary" onPress={goToCancel} style={styles.flex} />
          <Button
            label="Llamar"
            variant={arrived ? 'secondary' : 'primary'}
            accessibilityLabel={`Llamar a ${name}`}
            loading={call.isPending}
            onPress={() => call.mutate()}
            style={styles.flex}
          />
        </View>
      </View>

      <Modal visible={sos !== 'closed'} transparent animationType="fade" onRequestClose={() => setSos('closed')} statusBarTranslucent>
        <View style={styles.scrim}>
          <View style={styles.dialog} accessibilityViewIsModal>
            {sos === 'sent' ? (
              <SosSent send={send} contact={contact} driver={driver} onClose={() => setSos('closed')} />
            ) : (
              <SosConfirm onSend={() => { setSos('sent'); startSos(); }} onCancel={() => setSos('closed')} />
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  scroll: { gap: theme.spacing.sm },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: theme.size.screenPadding,
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radii.card,
    borderTopRightRadius: theme.radii.card,
  },
  banner: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.input, backgroundColor: theme.colors.successStrong },
  plateBox: { alignItems: 'center', padding: theme.spacing.md, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border },
  plate: { color: theme.colors.primary },
  pinBox: { alignItems: 'center', padding: theme.spacing.md, borderRadius: theme.radii.card, borderWidth: 2, borderColor: theme.colors.primary },
  center: { textAlign: 'center' },
  driver: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  actions: { flexDirection: 'row', gap: theme.spacing.sm },
  scrim: { flex: 1, justifyContent: 'center', padding: theme.size.screenPadding, backgroundColor: theme.colors.scrim },
  dialog: { gap: theme.spacing.sm, padding: theme.spacing.lg, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
});
