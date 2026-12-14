import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { Linking, Modal, ScrollView, StyleSheet, useWindowDimensions, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { RideMap, SosConfirm, SosSent, useHardwareBack, useRideGuard, useShareTrip, useSosSend, useTripPoints } from '@/lib/rideUi';
import { useActiveRide, useRideSession, useTripDriver, DRIVER_PLACEHOLDER } from '@/lib/useRide';
import { useLongStop } from '@/lib/useLongStop';
import { useTrustedContact } from '@/lib/useTrustedContact';
import { stopSharing, useSharedLink } from '@/lib/tripShare';
import { theme } from '@/theme/theme';

const noop = () => {}; // atras desactivado durante el viaje

const PANEL_MAX = 0.5; // fraccion de la pantalla que ocupa el panel; el mapa reserva lo mismo

const LONG_STOP_COUNTDOWN_S = 60;

export default function EnCurso() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { origin, destination } = useTripPoints();
  const { ride } = useActiveRide();
  const shared = useSharedLink(ride?.id);
  const driverQ = useTripDriver(ride?.driverId, ride?.vehicleId);
  const driver = driverQ.data ?? DRIVER_PLACEHOLDER;
  const driverPos = useRideSession((s) => s.driverPos);
  const ok = useRideGuard(['in_progress']);
  // Un solo Modal para toda la secuencia (alerta de parada, confirmacion y enviada).
  const { send, start: startSos } = useSosSend(ride?.id);
  // Un SOS enviado desde en-camino que sigue en curso o fallo: se muestra su resultado y se puede reintentar.
  const [sos, setSos] = useState<'closed' | 'stop' | 'confirm' | 'sent'>(send.isPending || send.isError ? 'sent' : 'closed');
  const { sharing, share } = useShareTrip(ride?.id, sos !== 'closed');
  const [left, setLeft] = useState(LONG_STOP_COUNTDOWN_S);
  const longStop = useLongStop(ok);
  const { contact } = useTrustedContact();
  useKeepAwake('ride'); // pantalla encendida mientras dura el viaje (esta pantalla solo vive en in_progress)
  useHardwareBack(sos === 'closed' || sos === 'stop' ? noop : () => setSos('closed'));

  // Parada larga detectada y sin otro dialogo abierto.
  useEffect(() => {
    if (!longStop.stopped || sos !== 'closed') return;
    longStop.dismiss();
    Vibration.vibrate([0, 500, 300, 500]);
    /* eslint-disable react-hooks/set-state-in-effect -- reaccion a la deteccion de parada + dialogo libre */
    setLeft(LONG_STOP_COUNTDOWN_S); // cada aviso empieza en 60 s, tambien tras "Estoy bien"
    setSos('stop');
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [longStop, sos]);

  useEffect(() => {
    if (sos !== 'stop') return;
    const id = setTimeout(() => {
      if (left <= 1) {
        setSos('sent'); // sin respuesta: mismo flujo que el SOS manual
        startSos();
      }
      setLeft((l) => l - 1);
    }, 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sos, left]);

  if (!ok || !ride) return null;
  const destName = destination?.name ?? 'Tu destino';
  const pos = driverPos?.rideId === ride.id ? driverPos : undefined;
  const name = driver.name;
  const car = [driver.brand, driver.model].filter(Boolean).join(' ');

  return (
    <View style={styles.root}>
      <RideMap origin={origin} destination={destination} driver={pos} route panel={PANEL_MAX} kind={ride.kind} />
      <View style={[styles.panel, { maxHeight: height * PANEL_MAX, paddingBottom: insets.bottom + theme.spacing.md }]}>
        <Text variant="title20" accessibilityRole="header">
          Viaje en curso
        </Text>
        {/* Titulo y SOS fijos; el resto se desplaza en pantallas bajas (360x640). */}
        <ScrollView style={styles.flexShrink} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View accessible accessibilityLabel={`Destino: ${destName}`}>
          <Text variant="body14" muted>
            Destino
          </Text>
          <Text variant="body16Medium" numberOfLines={1}>
            {destName}
          </Text>
        </View>
        <View accessible accessibilityLabel={`Conductor ${name}, placa ${driver.plate}`}>
          <Text variant="body16Medium">{name}</Text>
          <Text variant="body14" muted>
            {car} · {driver.plate}
          </Text>
        </View>
        {longStop.noPermission && (
          <>
            <Text variant="body14" muted>
              Activa la ubicación para recibir alertas de parada
            </Text>
            <Button label="Abrir ajustes" variant="secondary" onPress={() => Linking.openSettings().catch(() => {})} />
          </>
        )}
        <Button label="Compartir viaje" variant="secondary" loading={sharing} disabled={!driverQ.data} onPress={() => share(driver, destName)} />
        {shared && <Button label="Dejar de compartir" variant="secondary" onPress={() => stopSharing(ride.id)} />}
        </ScrollView>
        <Button label="SOS" variant="danger" accessibilityLabel="SOS, pedir ayuda" onPress={() => setSos('confirm')} />
      </View>

      <Modal visible={sos !== 'closed'} transparent animationType="fade" onRequestClose={() => {
          if (sos !== 'stop') setSos('closed');
        }} statusBarTranslucent>
        <View style={styles.scrim}>
          <View style={styles.dialog} accessibilityViewIsModal>
            {sos === 'stop' ? (
              <>
                <Text variant="title20" accessibilityRole="header" accessibilityLiveRegion="polite">
                  ¿Todo bien?
                </Text>
                <Text>El vehículo está detenido hace {longStop.minutes} min.</Text>
                <Text variant="body16Medium" accessibilityLabel={`Pediremos ayuda en ${left} segundos si no respondes`}>
                  Pediremos ayuda en {left} s si no respondes.
                </Text>
                <Button label="Estoy bien" onPress={() => { setSos('closed'); longStop.rearm(); }} />
                <Button label="Pedir ayuda" variant="danger" onPress={() => { setSos('sent'); startSos(); }} />
              </>
            ) : sos === 'sent' ? (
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
  scrim: { flex: 1, justifyContent: 'center', padding: theme.size.screenPadding, backgroundColor: theme.colors.scrim },
  dialog: { gap: theme.spacing.sm, padding: theme.spacing.lg, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
});
