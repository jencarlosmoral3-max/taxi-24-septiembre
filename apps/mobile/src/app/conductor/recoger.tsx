import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet, Button, RatingStars, Text, TextField } from '@/components';
import { MapScreen } from '@/components/driver/MapScreen';
import { NoMapPanel } from '@/components/driver/NoMapPanel';
import { driverArrived, startRide } from '@/lib/driver';
import { confirmAction, openNavigation, openUrl, useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { useRoute } from '@/lib/geo';
import { RideError, rideErrorMessage, uuidv4 } from '@/lib/rideCore';
import { cancelRide, getRideContact, triggerSos } from '@/lib/rides';
import { sosPosition } from '@/lib/rideUi';
import { useDriverAction, useDriverPhase, useMyPosition, usePassenger, type DriverRide } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

export default function Recoger() {
  const ok = useDriverPhaseGuard(['assigned', 'driver_arrived']);
  const { ride } = useDriverPhase();
  if (!ok || !ride) return null;
  return <RecogerView ride={ride} pickup={ride.origin} />; // sin coordenadas: pantalla sin mapa, no en blanco
}

function RecogerView({ ride, pickup: at }: { ride: DriverRide; pickup: { lat: number; lng: number } | null }) {
  const { run, busy } = useDriverAction();
  const passenger = usePassenger(ride.passengerId).data;
  const me = useMyPosition();
  const road = useRoute(me, at).data?.geometry;
  const [sheet, setSheet] = useState(false);
  const [pin, setPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null); // null = aun sin intentos
  const [locked, setLocked] = useState(false);
  const pinGuard = useRef(false); // ref: un doble toque no envia dos veces el PIN (cada intento malo cuenta)
  const eventId = useRef<string | null>(null); // una por pulsacion de SOS; reintentar con el mismo id no duplica la alerta
  const sos = useMutation({
    mutationFn: async () => {
      eventId.current ??= uuidv4();
      return triggerSos({ clientEventId: eventId.current, rideId: ride.id, position: await sosPosition() });
    },
  });
  const askSos = () =>
    Alert.alert('¿Enviar alerta de emergencia?', 'Avisaremos al sindicato.', [
      { text: 'Volver', style: 'cancel' },
      { text: 'Enviar alerta', style: 'destructive', onPress: () => { eventId.current = null; sos.reset(); sos.mutate(); } },
    ]);
  const error = locked
    ? 'PIN bloqueado: llama al pasajero o cancela el viaje'
    : attemptsLeft !== null
      ? `PIN incorrecto. Te quedan ${attemptsLeft} ${attemptsLeft === 1 ? 'intento' : 'intentos'}`
      : undefined;
  const confirmPin = async () => {
    if (pinGuard.current) return;
    pinGuard.current = true;
    setPinBusy(true);
    try {
      const r = await startRide(ride.id, pin);
      if (r.ok) {
        setSheet(false);
        return await run(async () => {}); // relee el viaje: pasa a "en curso"
      }
      setPin('');
      setLocked(r.error === 'pin_locked');
      setAttemptsLeft(r.attemptsLeft);
    } catch (e) {
      Alert.alert('No se pudo iniciar', rideErrorMessage(e));
      await run(async () => {}); // si el estado cambio (p. ej. cancelaron), la pantalla se corrige
    } finally {
      pinGuard.current = false;
      setPinBusy(false);
    }
  };
  const doCancel = () => run(() => cancelRide(ride.id, 'Cancelado por el conductor'));
  const ask = () => confirmAction('¿Cancelar el viaje?', 'El pasajero será avisado.', 'Cancelar viaje', doCancel);
  const call = () =>
    run(async () => {
      const c = await getRideContact(ride.id);
      if (!c?.phone) throw new RideError({ message: 'contact_phone_missing' });
      openUrl(`tel:+${c.phone.replace(/\D/g, '')}`);
    });
  useBackConfirm('Tienes un viaje asignado', '¿Quieres cancelarlo?', 'Cancelar viaje', doCancel);

  const pickup = { name: ride.originText };
  const rating = passenger?.rating ?? 0;
  const here = ride.status === 'driver_arrived';
  const panel = (
    <>
      <Text variant="body14Medium" muted accessibilityLiveRegion="polite">
        {here ? 'Avisamos al pasajero que llegaste' : 'Ve a recoger a'}
      </Text>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text variant="title20">{passenger?.name ?? 'Pasajero'}</Text>
          <Text muted numberOfLines={1}>
            {pickup.name}
          </Text>
        </View>
        <View style={styles.rating}>
          <RatingStars value={rating} />
          <Text variant="body14" muted>
            {rating.toFixed(1).replace('.', ',')}
          </Text>
        </View>
      </View>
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
        {at && <Button label="Navegar" variant="secondary" style={styles.flex} onPress={() => openNavigation(at.lat, at.lng)} />}
        <Button label="Llamar" variant="secondary" style={styles.flex} onPress={call} disabled={busy} />
        <Button label="SOS" variant="danger" style={styles.flex} accessibilityLabel="SOS, enviar alerta de emergencia" onPress={askSos} />
      </View>
      {here ? <Button label="Iniciar viaje" onPress={() => setSheet(true)} /> : <Button label="Llegué" loading={busy} onPress={() => run(() => driverArrived(ride.id))} />}
      <Pressable accessibilityRole="button" accessibilityLabel="Cancelar viaje" disabled={busy} onPress={ask} style={styles.cancel}>
        <Text variant="body16Medium" color={theme.colors.danger}>
          Cancelar viaje
        </Text>
      </Pressable>
      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title="PIN del pasajero">
        <Text muted>Pídele al pasajero el PIN de 4 dígitos que ve en su pantalla.</Text>
        <TextField
          label="PIN de 4 dígitos"
          value={pin}
          onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))}
          error={error}
          editable={!locked}
          inputMode="numeric"
          keyboardType="number-pad"
          maxLength={4}
          autoFocus
          textAlign="center"
          inputStyle={styles.pin}
        />
        <Button label="Confirmar PIN" loading={pinBusy} disabled={locked || pin.length !== 4} onPress={confirmPin} />
        {locked && <Button label="Llamar al pasajero" variant="secondary" loading={busy} onPress={call} />}
        {locked && <Button label="Cancelar viaje" variant="secondary" onPress={() => { setSheet(false); ask(); }} />}
      </BottomSheet>
    </>
  );
  if (!at) return <NoMapPanel origin={pickup.name}>{panel}</NoMapPanel>;
  return (
    <MapScreen center={[at.lng, at.lat]} zoom={15} route={road ?? undefined} pins={[{ lngLat: [at.lng, at.lat], kind: 'pickup', label: `Recogida: ${pickup.name}` }]}>
      {panel}
    </MapScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  flex: { flex: 1 },
  pin: { ...theme.typography.amount32, letterSpacing: theme.spacing.md },
  rating: { alignItems: 'flex-end' },
  sos: { padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.danger },
  cancel: { minHeight: theme.size.touchMin, alignItems: 'center', justifyContent: 'center', marginTop: theme.spacing.xl }, // lejos del boton principal: evita cancelar sin querer
});
