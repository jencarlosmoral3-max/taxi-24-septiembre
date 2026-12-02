import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet, Button, RatingStars, Text, TextField } from '@/components';
import { MapScreen } from '@/components/driver/MapScreen';
import { DEMO_PASSENGER_PHONE, DEMO_RIDE_PIN, PIN_MAX_ATTEMPTS } from '@/demo/driverExtras';
import { DEMO_PICKUP_ROUTE } from '@/demo/route';
import { useDemoDriver } from '@/demo/useDemoDriver';
import { confirmAction, openNavigation, useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { theme } from '@/theme/theme';

export default function Recoger() {
  const ok = useDriverPhaseGuard(['assigned', 'driver_arrived']);
  const phase = useDemoDriver((s) => s.phase);
  const request = useDemoDriver((s) => s.request);
  const arrived = useDemoDriver((s) => s.arrived);
  const start = useDemoDriver((s) => s.start);
  const cancel = useDemoDriver((s) => s.cancel);
  const [sheet, setSheet] = useState(false);
  const [pin, setPin] = useState('');
  const [fails, setFails] = useState(0);
  const locked = fails >= PIN_MAX_ATTEMPTS;
  const left = PIN_MAX_ATTEMPTS - fails;
  const error = locked
    ? 'PIN bloqueado: llama al pasajero o cancela el viaje'
    : fails > 0
      ? `PIN incorrecto. Te quedan ${left} ${left === 1 ? 'intento' : 'intentos'}`
      : undefined;
  const confirmPin = () => {
    if (pin === DEMO_RIDE_PIN) {
      setSheet(false);
      return start();
    }
    setFails((n) => n + 1);
    setPin('');
  };
  const ask = () => confirmAction('¿Cancelar el viaje?', 'El pasajero será avisado.', 'Cancelar viaje', cancel);
  useBackConfirm('Tienes un viaje asignado', '¿Quieres cancelarlo?', 'Cancelar viaje', cancel);
  if (!ok || !request) return null;

  const { pickup, passenger } = request;
  const here = phase === 'driver_arrived';
  return (
    <MapScreen
      center={[pickup.lng, pickup.lat]}
      zoom={15}
      route={DEMO_PICKUP_ROUTE}
      pins={[{ lngLat: [pickup.lng, pickup.lat], kind: 'pickup', label: `Recogida: ${pickup.name}` }]}
    >
      <Text variant="body14Medium" muted accessibilityLiveRegion="polite">
        {here ? 'Avisamos al pasajero que llegaste' : 'Ve a recoger a'}
      </Text>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text variant="title20">{passenger.full_name}</Text>
          <Text muted numberOfLines={1}>
            {pickup.name}
          </Text>
        </View>
        <View style={styles.rating}>
          <RatingStars value={passenger.rating_avg ?? 0} />
          <Text variant="body14" muted>
            {(passenger.rating_avg ?? 0).toFixed(1).replace('.', ',')}
          </Text>
        </View>
      </View>
      <View style={styles.row}>
        <Button label="Navegar" variant="secondary" style={styles.flex} onPress={() => openNavigation(pickup.lat, pickup.lng)} />
        <Button label="Llamar" variant="secondary" style={styles.flex} onPress={() => Alert.alert('Llamada (demo)', `En la versión real se llamaría al pasajero (${DEMO_PASSENGER_PHONE}).`)} />
      </View>
      {here ? <Button label="Iniciar viaje" onPress={() => setSheet(true)} /> : <Button label="Llegué" onPress={arrived} />}
      <Pressable accessibilityRole="button" onPress={ask} style={styles.cancel}>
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
        <Text variant="body14" muted>Demo: el PIN es {DEMO_RIDE_PIN}</Text>
        <Button label="Confirmar PIN" disabled={locked || pin.length !== 4} onPress={confirmPin} />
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
