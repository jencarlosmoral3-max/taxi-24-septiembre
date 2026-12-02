import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Linking, Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { rideErrorMessage, uuidv4 } from '@/lib/rideCore';
import { RideMap, shareTrip, sosPosition, sosWhatsApp, useHardwareBack, useRideGuard, useTripPoints } from '@/lib/rideUi';
import { triggerSos } from '@/lib/rides';
import { useActiveRide, useTripDriver, DRIVER_PLACEHOLDER } from '@/lib/useRide';
import { useLongStop } from '@/lib/useLongStop';
import { useTrustedContact } from '@/lib/useTrustedContact';
import { theme } from '@/theme/theme';

const noop = () => {}; // atras desactivado durante el viaje

const LONG_STOP_COUNTDOWN_S = 60;

export default function EnCurso() {
  const insets = useSafeAreaInsets();
  const { origin, destination } = useTripPoints();
  const { ride } = useActiveRide();
  const driverQ = useTripDriver(ride?.driverId, ride?.vehicleId);
  const driver = driverQ.data ?? DRIVER_PLACEHOLDER;
  const ok = useRideGuard(['in_progress']);
  // Un solo Modal para toda la secuencia (alerta de parada, confirmacion y enviada).
  const [sos, setSos] = useState<'closed' | 'stop' | 'confirm' | 'sent'>('closed');
  const [left, setLeft] = useState(LONG_STOP_COUNTDOWN_S);
  const longStop = useLongStop(ok);
  const { contact } = useTrustedContact();
  const eventId = useRef<string | null>(null); // una por pulsacion; reintentar con el mismo id no duplica la alerta
  const send = useMutation({
    mutationFn: async () => {
      eventId.current ??= uuidv4();
      return triggerSos({ clientEventId: eventId.current, rideId: ride?.id, position: await sosPosition() });
    },
    onSuccess: () => setSos('sent'),
  });
  const startSos = () => {
    eventId.current = null;
    send.reset();
    send.mutate();
  };
  useHardwareBack(sos === 'closed' || sos === 'stop' ? noop : () => setSos('closed'));

  // Parada larga detectada y sin otro dialogo abierto.
  useEffect(() => {
    if (!longStop.stopped || sos !== 'closed') return;
    longStop.dismiss();
    setSos('stop'); // eslint-disable-line react-hooks/set-state-in-effect -- reaccion a la deteccion de parada + dialogo libre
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
  const name = driver.name;
  const car = [driver.brand, driver.model].filter(Boolean).join(' ');

  return (
    <View style={styles.root}>
      <RideMap origin={origin} destination={destination} route kind={ride.kind} />
      <View style={[styles.panel, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        <Text variant="title20" accessibilityRole="header">
          Viaje en curso
        </Text>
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
        <Button label="SOS" variant="danger" accessibilityLabel="SOS, pedir ayuda" onPress={() => setSos('confirm')} />
        <Button label="Compartir viaje" variant="secondary" disabled={!driverQ.data} onPress={() => shareTrip(driver, destName)} />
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
                <Button label="Estoy bien" onPress={() => setSos('closed')} />
                <Button label="Pedir ayuda" variant="danger" onPress={() => { setSos('sent'); startSos(); }} />
              </>
            ) : sos === 'sent' ? (
              <>
                <Text variant="title20" accessibilityRole="header" accessibilityLiveRegion="polite">
                  {send.isError ? 'No se pudo enviar la alerta' : send.isPending ? 'Enviando alerta…' : 'Alerta enviada'}
                </Text>
                {send.isError ? (
                  <Text accessibilityRole="alert">{rideErrorMessage(send.error)} Llama al 110.</Text>
                ) : (
                  <Text muted>{send.isPending ? 'Avisando al sindicato con tu ubicación.' : 'Avisamos al sindicato con tu ubicación. Si es una emergencia, llama al 110.'}</Text>
                )}
                {send.isError && <Button label="Reintentar" onPress={() => send.mutate()} />}
                <Button label="Llamar al 110" variant="danger" onPress={() => Linking.openURL('tel:110').catch(() => {})} />
                {contact && <Button label={`Avisar a ${contact.name} por WhatsApp`} onPress={() => sosWhatsApp(contact.phone, driver)} />}
                <Button label="Cerrar" variant="secondary" onPress={() => setSos('closed')} />
              </>
            ) : (
              <>
                <Text variant="title20" accessibilityRole="header">
                  ¿Pedir ayuda?
                </Text>
                <Text muted>Avisará al sindicato con tu ubicación.</Text>
                <Button label="Enviar alerta" variant="danger" onPress={() => { setSos('sent'); startSos(); }} />
                <Button label="Cancelar" variant="secondary" onPress={() => setSos('closed')} />
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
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
