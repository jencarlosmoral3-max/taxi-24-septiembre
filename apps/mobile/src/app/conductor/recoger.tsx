import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet, Button, RatingStars, Text, TextField } from '@/components';
import { MapScreen } from '@/components/driver/MapScreen';
import { NoMapPanel } from '@/components/driver/NoMapPanel';
import { QuickMessages } from '@/components/QuickMessages';
import { useSos } from '@/components/driver/useSos';
import { PIN_DEMO, esDemo } from '@/lib/demo';
import { driverArrived, startRide } from '@/lib/driver';
import { confirmAction, openNavigation, openUrl, useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { useRoute } from '@/lib/geo';
import { RideError, rideErrorMessage } from '@/lib/rideCore';
import { cancelRide, getRideContact } from '@/lib/rides';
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
  const { ask: askSos, status: sosStatus } = useSos(ride.id);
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
        return await run(async () => {}, { to: 'in_progress', rideId: ride.id }); // escribe y relee el viaje: pasa a "en curso"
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
  const doCancel = () => run(() => cancelRide(ride.id, 'Cancelado por el conductor'), { to: 'cancelled_driver', rideId: ride.id });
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
  const body = (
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
        {passenger && (
          <View style={styles.rating}>
            <RatingStars value={rating} />
            {rating > 0 && (
              <Text variant="body14" muted>
                {rating.toFixed(1).replace('.', ',')}
              </Text>
            )}
          </View>
        )}
      </View>
      <QuickMessages role="driver" rideId={ride.id} />
      {sosStatus}
      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title="PIN del pasajero">
        <Text muted>Pídele al pasajero el PIN de 4 dígitos que ve en su pantalla.</Text>
        {esDemo() && <Text variant="body14" muted>PIN de prueba: {PIN_DEMO}</Text>}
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
  // Acciones fijas abajo: con letra grande la hoja se desplaza, pero SOS y la acción principal siempre se ven.
  const footer = (
    <>
      <View style={styles.row}>
        {at && <Button label="Navegar" variant="secondary" style={styles.action} onPress={() => openNavigation(at.lat, at.lng)} />}
        <Button label="Llamar" variant="secondary" style={styles.action} onPress={call} disabled={busy} />
        <Button label="SOS" variant="danger" style={styles.action} accessibilityLabel="SOS, enviar alerta de emergencia" onPress={askSos} />
      </View>
      {here ? <Button label="Iniciar viaje" onPress={() => setSheet(true)} /> : <Button label="Llegué" loading={busy} onPress={() => run(() => driverArrived(ride.id), { to: 'driver_arrived', rideId: ride.id })} />}
      <Pressable accessibilityRole="button" accessibilityLabel="Cancelar viaje" disabled={busy} onPress={ask} style={styles.cancel}>
        <Text variant="body16Medium" color={theme.colors.danger}>
          Cancelar viaje
        </Text>
      </Pressable>
    </>
  );
  if (!at) return <NoMapPanel origin={pickup.name} footer={footer}>{body}</NoMapPanel>;
  return (
    <MapScreen center={[at.lng, at.lat]} zoom={15} route={road ?? undefined} pins={[{ lngLat: [at.lng, at.lat], kind: 'pickup', label: `Recogida: ${pickup.name}` }]} footer={footer} sheetKey={ride.status}>
      {body}
    </MapScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  flex: { flex: 1 },
  action: { flex: 1, paddingHorizontal: theme.spacing['2xs'] }, // tres botones en 360 dp: con el relleno normal "Navegar" se parte en dos lineas
  pin: { ...theme.typography.amount32, letterSpacing: theme.spacing.md },
  rating: { alignItems: 'flex-end' },
  cancel: { minHeight: theme.size.touchMin, alignItems: 'center', justifyContent: 'center', marginTop: theme.spacing.xl }, // lejos del boton principal: evita cancelar sin querer
});
