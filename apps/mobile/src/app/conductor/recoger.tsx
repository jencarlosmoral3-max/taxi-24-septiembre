import { useRef, useState } from 'react';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet, Button, RatingStars, Text, TextField, VehicleMarker, VyroCamera } from '@/components';
import { MapScreen } from '@/components/driver/MapScreen';
import { MapTools } from '@/components/driver/MapTools';
import { NoMapPanel } from '@/components/driver/NoMapPanel';
import { QuickMessages } from '@/components/QuickMessages';
import { useSos } from '@/components/driver/useSos';
import { driverArrived, startRide } from '@/lib/driver';
import { routeAhead } from '@/lib/driverCore';
import { confirmAction, openNavigation, openUrl, useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { useRoute } from '@/lib/geo';
import { distanceM, frameBounds, RideError, rideErrorMessage } from '@/lib/rideCore';
import { cancelRide, getRideContact } from '@/lib/rides';
import { useDriverAction, useDriverApplication, useDriverLocal, useDriverPhase, useMyPosition, usePassenger, type DriverRide } from '@/lib/useDriver';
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
  const car = useDriverLocal((s) => s.pos) ?? me; // en vivo; la ruta usa `me` para no pedirla en cada posicion
  // Encuadra conductor y recogida. Se rehace si el conductor se aleja del punto encuadrado (menos margen cerca de la recogida, donde el mapa
  // muestra poco), salvo que ya haya movido el mapa con el dedo.
  const [framed, setFramed] = useState(car);
  const [moved, setMoved] = useState(false);
  const far = framed && at ? Math.min(300, Math.max(100, distanceM(framed, at) / 2)) : 0;
  if (car && (!framed || (!moved && distanceM(car, framed) > far))) setFramed(car);
  const kind = useDriverApplication().data?.vehicle?.kind ?? 'taxi';
  const { height } = useWindowDimensions();
  const top = useSafeAreaInsets().top;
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
      <Text variant="body14" muted accessibilityLiveRegion="polite">
        {here ? 'Avisamos al pasajero que llegaste' : 'Ve a recoger a'}
      </Text>
      <View style={styles.row}>
        <Text variant="title24" numberOfLines={1} style={styles.flex}>
          {passenger?.name ?? 'Pasajero'}
        </Text>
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
      <View style={styles.row} accessible accessibilityLabel={`Recogida: ${pickup.name}`}>
        <View style={styles.dot} />
        <Text variant="body16Medium" numberOfLines={2} style={styles.flex}>
          {pickup.name}
        </Text>
      </View>
      <QuickMessages role="driver" rideId={ride.id} />
      {sosStatus}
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
  // Acción principal fija abajo: con letra grande la hoja se desplaza, pero SOS y la acción principal siempre se ven.
  const tools = <MapTools onSos={askSos} onNavigate={at ? () => openNavigation(at.lat, at.lng) : undefined} onCall={call} callDisabled={busy} />;
  const footer = (
    <>
      {here ? <Button label="Iniciar viaje" onPress={() => setSheet(true)} /> : <Button label="Llegué" loading={busy} onPress={() => run(() => driverArrived(ride.id), { to: 'driver_arrived', rideId: ride.id })} />}
      <Button label="Cancelar viaje" variant="text" labelColor={theme.colors.danger} disabled={busy} onPress={ask} style={styles.cancel} />
    </>
  );
  if (!at) return <NoMapPanel origin={pickup.name} footer={<>{tools}{footer}</>}>{body}</NoMapPanel>;
  return (
    <MapScreen
      center={[at.lng, at.lat]}
      zoom={15}
      route={road && car ? [[car.lng, car.lat], ...routeAhead(road, car)] : undefined}
      pins={[{ lngLat: [at.lng, at.lat], kind: 'pickup', label: `Recogida: ${pickup.name}` }]}
      camera={
        framed && (
          <VyroCamera
            key={`${framed.lat},${framed.lng}`}
            initialViewState={{ bounds: frameBounds([at, framed]), padding: { top: top + theme.size.screenPadding * 2, left: theme.size.screenPadding * 2, right: theme.size.screenPadding * 2, bottom: height * 0.66 } }}
          />
        )
      }
      onUserMove={() => setMoved(true)}
      mapChildren={car && <VehicleMarker lngLat={[car.lng, car.lat]} kind={kind} />}
      footer={footer}
      above={tools}
      sheetKey={ride.status}
    >
      {body}
    </MapScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  flex: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.primary },
  pin: { ...theme.typography.amount32, letterSpacing: theme.spacing.md },
  rating: { alignItems: 'flex-end' },
  cancel: { marginTop: theme.spacing.xs }, // el principal queda arriba y aparte: evita cancelar sin querer
});
