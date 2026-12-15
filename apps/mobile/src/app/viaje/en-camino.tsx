import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, StyleSheet, View } from 'react-native';

import { Button, MapSheet, RoundButton, Text } from '@/components';
import { QuickMessages } from '@/components/QuickMessages';
import { socioTag } from '@/lib/driverCore';
import { hapticWarn } from '@/lib/haptics';
import { VEHICLE_NOUN } from '@/lib/labels';
import { distanceM, rideErrorMessage, staleMinutes } from '@/lib/rideCore';
import { RideMap, SosConfirm, SosSent, useGoToCancel, useHardwareBack, useRideGuard, useShareTrip, useSosSend, useTripPoints } from '@/lib/rideUi';
import { getRideContact } from '@/lib/rides';
import { useActiveRide, useRideSession, useRidePin, useTripDriver, DRIVER_PLACEHOLDER } from '@/lib/useRide';
import { useTrustedContact } from '@/lib/useTrustedContact';
import { stopSharing, useSharedLink } from '@/lib/tripShare';
import { theme } from '@/theme/theme';

const PANEL_MAX = 0.75; // fraccion maxima de la pantalla que ocupa la hoja (MapSheet); el mapa reserva lo mismo

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function EnCamino() {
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

  // Aviso háptico al pasar a "llegó" (no si la pantalla se abre ya con el conductor en la puerta).
  const arrivedNow = ride?.status === 'driver_arrived';
  const wasArrived = useRef(arrivedNow);
  useEffect(() => {
    if (arrivedNow && !wasArrived.current) hapticWarn();
    wasArrived.current = arrivedNow;
  }, [arrivedNow]);

  if (!ok || !ride) return null;
  const kind = ride.kind;
  const arrived = ride.status === 'driver_arrived';
  const pos = driverPos?.rideId === ride.id ? driverPos : undefined;
  const away = pos ? distanceM(pos, origin) : null;
  const awayText = away === null ? 'Tu conductor va en camino' : away < 1000 ? `Tu conductor está a ${Math.max(50, Math.round(away / 50) * 50)} m` : `Tu conductor está a ${(away / 1000).toFixed(1).replace('.', ',')} km`;
  const stale = pos ? staleMinutes(pos.at, now) : null; // sin ubicacion en segundo plano: el punto puede ser viejo
  const name = driverQ.isError ? 'Conductor' : driver.name;
  const car = [driver.brand, driver.model, driver.color].filter(Boolean).join(' ');

  const rating = driverQ.data && driver.rating > 0 ? driver.rating.toFixed(1).replace('.', ',') : null;

  return (
    <View style={styles.root}>
      <RideMap origin={origin} driver={pos} panel={PANEL_MAX} kind={kind} pulse />
      <MapSheet
        animateKey={arrived ? 'llego' : 'camino'}
        footer={
          <>
            {/* Pie fijo: mensajes, SOS y cancelar nunca dependen del scroll. */}
            <QuickMessages
              role="passenger"
              rideId={ride.id}
              trailing={<RoundButton icon="phone-outline" label={`Llamar a ${name}`} onPress={() => !call.isPending && call.mutate()} />}
            />
            <View style={styles.actions}>
              <Button label="Compartir viaje en vivo" loading={sharing} disabled={!driverQ.data} onPress={() => share(driver, destination?.name ?? 'Sin destino')} style={styles.flex} />
              <Button label="SOS" variant="danger" accessibilityLabel="SOS, pedir ayuda" onPress={() => setSos('confirm')} style={styles.sos} />
            </View>
            <Button label="Cancelar viaje" variant="text" labelColor={theme.colors.danger} onPress={goToCancel} />
          </>
        }
      >
        {arrived ? (
          <View style={styles.arrived} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${cap(VEHICLE_NOUN[kind].tu)} llegó. Placa ${driver.plate}`}>
            <MaterialCommunityIcons name="check-circle" size={theme.size.starInput} color={theme.colors.success} />
            <Text variant="title20" style={styles.flex}>{cap(VEHICLE_NOUN[kind].tu)} llegó</Text>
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
        <View accessible accessibilityLabel={`Conductor ${name}${rating ? `, calificación ${rating}` : ''}. ${socioTag(driver.unionNumber)}. ${car}`}>
          <Text variant="body14" muted>
            {name}
            {rating ? ` · ★ ${rating}` : ''}
          </Text>
          <Text variant="body14" muted>
            {socioTag(driver.unionNumber)}
            {car ? ` · ${car}` : ''}
          </Text>
        </View>

        <View style={styles.ids}>
          <View style={styles.plateCol} accessible accessibilityLabel={`Placa ${driver.plate}. ${car}`}>
            <Text variant="body14" muted>Placa</Text>
            <Text variant="amount32" maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {driver.plate}
            </Text>
          </View>
          <View style={styles.divider} />
          <View
            style={styles.pinCol}
            accessible
            accessibilityLabel={pin ? `Tu PIN de abordaje: ${pin.split('').join(', ')}. Díctaselo al conductor; sin PIN no puede iniciar el viaje.` : 'Tu PIN de abordaje'}
          >
            <Text variant="body14" muted>Tu PIN</Text>
            {pin ? (
              <Text variant="amount32" maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.pin}>
                {pin}
              </Text>
            ) : pinQ.isLoading ? (
              <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Cargando tu PIN de abordaje" style={styles.spinner} />
            ) : (
              <Text variant="amount32" muted>—</Text>
            )}
          </View>
        </View>
        {!!pin && (
          <Text variant="body14" muted>
            Díctaselo al conductor; sin PIN no puede iniciar el viaje.
          </Text>
        )}

        {pinQ.isError && (
          <View style={styles.retry}>
            <Text variant="body14" accessibilityRole="alert">
              No pudimos cargar tu PIN de abordaje.
            </Text>
            <Button label="Reintentar" variant="secondary" loading={pinQ.isFetching} onPress={() => pinQ.refetch()} />
          </View>
        )}
        {driverQ.isError && (
          <View style={styles.retry}>
            <Text variant="body14" accessibilityRole="alert">
              No pudimos cargar los datos de tu conductor.
            </Text>
            <Button label="Reintentar" variant="secondary" loading={driverQ.isFetching} onPress={() => driverQ.refetch()} />
          </View>
        )}
        {shared && <Button label="Dejar de compartir" variant="secondary" onPress={() => stopSharing(ride.id)} />}
      </MapSheet>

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
  arrived: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  ids: { flexDirection: 'row', alignItems: 'stretch', marginTop: theme.spacing['2xs'] },
  plateCol: { flex: 3, minWidth: 0 },
  divider: { width: StyleSheet.hairlineWidth * 2, marginVertical: theme.spacing['2xs'], marginHorizontal: theme.spacing.md, backgroundColor: theme.colors.border },
  pinCol: { flex: 2, minWidth: 0 },
  pin: { letterSpacing: 6 },
  spinner: { alignSelf: 'flex-start', marginTop: theme.spacing.xs },
  retry: { gap: theme.spacing.xs },
  actions: { flexDirection: 'row', gap: theme.spacing.xs },
  sos: { width: theme.size.touchMin + theme.spacing.md, paddingHorizontal: 0 },
  scrim: { flex: 1, justifyContent: 'center', padding: theme.size.screenPadding, backgroundColor: theme.colors.scrim },
  dialog: { gap: theme.spacing.sm, padding: theme.spacing.lg, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
});
