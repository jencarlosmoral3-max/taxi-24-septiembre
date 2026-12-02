import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet, Button, RatingStars, Text, TextField } from '@/components';
import { MapScreen } from '@/components/driver/MapScreen';
import { driverArrived, startRide } from '@/lib/driver';
import { confirmAction, openNavigation, openUrl, useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { useRoute } from '@/lib/geo';
import { rideErrorMessage } from '@/lib/rideCore';
import { cancelRide, getRideContact } from '@/lib/rides';
import { useDriverAction, useDriverPhase, useMyPosition, usePassenger, type DriverRide } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

export default function Recoger() {
  const ok = useDriverPhaseGuard(['assigned', 'driver_arrived']);
  const { ride } = useDriverPhase();
  if (!ok || !ride?.origin) return null;
  return <RecogerView ride={ride} pickup={ride.origin} />;
}

function RecogerView({ ride, pickup: at }: { ride: DriverRide; pickup: { lat: number; lng: number } }) {
  const { run, busy } = useDriverAction();
  const passenger = usePassenger(ride.passengerId).data;
  const me = useMyPosition();
  const road = useRoute(me, at).data?.geometry;
  const [sheet, setSheet] = useState(false);
  const [pin, setPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null); // null = aun sin intentos
  const [locked, setLocked] = useState(false);
  const error = locked
    ? 'PIN bloqueado: llama al pasajero o cancela el viaje'
    : attemptsLeft !== null
      ? `PIN incorrecto. Te quedan ${attemptsLeft} ${attemptsLeft === 1 ? 'intento' : 'intentos'}`
      : undefined;
  const confirmPin = async () => {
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
      setPinBusy(false);
    }
  };
  const doCancel = () => run(() => cancelRide(ride.id, 'Cancelado por el conductor'));
  const ask = () => confirmAction('¿Cancelar el viaje?', 'El pasajero será avisado.', 'Cancelar viaje', doCancel);
  const call = () =>
    run(async () => {
      const c = await getRideContact(ride.id);
      if (!c?.phone) throw new Error('sin telefono');
      openUrl(`tel:+${c.phone.replace(/\D/g, '')}`);
    });
  useBackConfirm('Tienes un viaje asignado', '¿Quieres cancelarlo?', 'Cancelar viaje', doCancel);

  const pickup = { lat: at.lat, lng: at.lng, name: ride.originText };
  const rating = passenger?.rating ?? 0;
  const here = ride.status === 'driver_arrived';
  return (
    <MapScreen
      center={[pickup.lng, pickup.lat]}
      zoom={15}
      route={road ?? undefined}
      pins={[{ lngLat: [pickup.lng, pickup.lat], kind: 'pickup', label: `Recogida: ${pickup.name}` }]}
    >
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
      <View style={styles.row}>
        <Button label="Navegar" variant="secondary" style={styles.flex} onPress={() => openNavigation(pickup.lat, pickup.lng)} />
        <Button label="Llamar" variant="secondary" style={styles.flex} onPress={call} disabled={busy} />
      </View>
      {here ? <Button label="Iniciar viaje" onPress={() => setSheet(true)} /> : <Button label="Llegué" loading={busy} onPress={() => run(() => driverArrived(ride.id))} />}
      <Pressable accessibilityRole="button" disabled={busy} onPress={ask} style={styles.cancel}>
        <Text variant="body16Medium" color={theme.colors.danger}>
          Cancelar viaje
        </Text>
      </Pressable>
      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title="PIN del pasajero">
        <Text muted>Pídele al pasajero los 4 dígitos de su PIN para comenzar el viaje.</Text>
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
        {locked && <Button label="Cancelar viaje" variant="secondary" onPress={() => { setSheet(false); ask(); }} />}
      </BottomSheet>
    </MapScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  flex: { flex: 1 },
  pin: { ...theme.typography.amount32, letterSpacing: theme.spacing.md },
  rating: { alignItems: 'flex-end' },
  cancel: { minHeight: theme.size.touchMin, alignItems: 'center', justifyContent: 'center' },
});
