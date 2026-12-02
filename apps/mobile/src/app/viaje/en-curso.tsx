import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { RideMap, shareTrip, sosWhatsApp, useHardwareBack, useRideGuard, useRideOrigin } from '@/demo/passengerExtras';
import { useDemoRide } from '@/demo/useDemoRide';
import { useTrustedContact } from '@/store/trustedContact';
import { useTripDraft } from '@/store/tripDraft';
import { theme } from '@/theme/theme';

const noop = () => {}; // atras desactivado durante el viaje

// Demo: a los 20 s de iniciar el viaje se simula una parada larga. En fase 2 el disparo viene de
// app_config.long_stop_s y del GPS real del vehiculo.
const LONG_STOP_AFTER_MS = 20_000;
const LONG_STOP_COUNTDOWN_S = 60;

export default function EnCurso() {
  const insets = useSafeAreaInsets();
  const origin = useRideOrigin();
  const destination = useTripDraft((s) => s.destination);
  const { driver, completeRide, longStopShown, markLongStopShown } = useDemoRide();
  const ok = useRideGuard(['in_progress']);
  // Un solo Modal para toda la secuencia (alerta de parada, confirmacion y enviada).
  const [sos, setSos] = useState<'closed' | 'stop' | 'confirm' | 'sent'>('closed');
  const [left, setLeft] = useState(LONG_STOP_COUNTDOWN_S);
  const [stopDue, setStopDue] = useState(false); // el temporizador vencio; se muestra cuando no haya otro dialogo
  const contact = useTrustedContact((s) => s.contact);
  useHardwareBack(sos === 'closed' ? noop : sos === 'stop' ? noop : () => setSos('closed'));

  useEffect(() => {
    if (longStopShown) return;
    const id = setTimeout(() => setStopDue(true), LONG_STOP_AFTER_MS);
    return () => clearTimeout(id);
  }, [longStopShown]);

  useEffect(() => {
    if (!stopDue || longStopShown || sos !== 'closed') return;
    markLongStopShown();
    setSos('stop'); // eslint-disable-line react-hooks/set-state-in-effect -- reaccion a un vencimiento de temporizador + dialogo libre
  }, [stopDue, longStopShown, sos, markLongStopShown]);

  useEffect(() => {
    if (sos !== 'stop') return;
    const id = setTimeout(() => {
      if (left <= 1) setSos('sent'); // sin respuesta: mismo flujo que el SOS manual
      setLeft((l) => l - 1);
    }, 1000);
    return () => clearTimeout(id);
  }, [sos, left]);

  if (!ok || !driver) return null;
  const destName = destination?.name ?? 'Tu destino';
  const name = driver.profile.full_name ?? 'Conductor';
  const car = [driver.vehicle.brand, driver.vehicle.model].filter(Boolean).join(' ');

  return (
    <View style={styles.root}>
      <RideMap origin={origin} destination={destination ?? undefined} route />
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
        <View accessible accessibilityLabel={`Conductor ${name}, placa ${driver.vehicle.plate}`}>
          <Text variant="body16Medium">{name}</Text>
          <Text variant="body14" muted>
            {car} · {driver.vehicle.plate}
          </Text>
        </View>
        <Button label="SOS" variant="danger" accessibilityLabel="SOS, pedir ayuda" onPress={() => setSos('confirm')} />
        <Button label="Compartir viaje" variant="secondary" onPress={() => shareTrip(driver, destName)} />
        <Button label="Llegamos (demo)" variant="secondary" onPress={completeRide} />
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
                <Text>El vehículo está detenido hace 5 min.</Text>
                <Text variant="body16Medium" accessibilityLabel={`Pediremos ayuda en ${left} segundos si no respondes`}>
                  Pediremos ayuda en {left} s si no respondes.
                </Text>
                <Button label="Estoy bien" onPress={() => setSos('closed')} />
                <Button label="Pedir ayuda" variant="danger" onPress={() => setSos('sent')} />
              </>
            ) : sos === 'sent' ? (
              <>
                <Text variant="title20" accessibilityRole="header" accessibilityLiveRegion="polite">
                  Alerta enviada (demo)
                </Text>
                <Text muted>En la versión real se llamaría al 110 y se avisaría al sindicato.</Text>
                {contact && (
                  <Button
                    label={`Avisar a ${contact.name} por WhatsApp`}
                    onPress={() => sosWhatsApp(contact.phone, driver)}
                  />
                )}
                <Button label="Cerrar" variant="secondary" onPress={() => setSos('closed')} />
              </>
            ) : (
              <>
                <Text variant="title20" accessibilityRole="header">
                  ¿Pedir ayuda?
                </Text>
                <Text muted>Llamará al 110 y avisará al sindicato.</Text>
                <Button label="Enviar alerta" variant="danger" onPress={() => setSos('sent')} />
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
