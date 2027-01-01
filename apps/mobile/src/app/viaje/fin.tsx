import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Button, MapSheet, RatingStars, Text, TextField } from '@/components';
import { QrView } from '@/components/QrView';
import { formatMoney } from '@/lib/money';
import { getQrImage, shareQr, useQrImage, useRideQr } from '@/lib/qr';
import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { hapticSoft } from '@/lib/haptics';
import { RideMap, useHardwareBack, useRideGuard, useTripPoints } from '@/lib/rideUi';
import { rateRide } from '@/lib/rides';
import { useActiveRide, useRideSession, useTripDriver, DRIVER_PLACEHOLDER } from '@/lib/useRide';
import { useTripDraft } from '@/store/tripDraft';
import { theme } from '@/theme/theme';

const noop = () => {};

export default function Fin() {
  const { origin, destination } = useTripPoints();
  const { ride } = useActiveRide();
  const driverQ = useTripDriver(ride?.driverId, ride?.vehicleId);
  const driver = driverQ.data ?? DRIVER_PLACEHOLDER;
  const setDestination = useTripDraft((s) => s.setDestination);
  const ok = useRideGuard(['completed']);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  useHardwareBack(noop);
  const { width } = useWindowDimensions();
  const qrPath = useRideQr(ride?.id, ok && !!ride);
  const qrImg = useQrImage(qrPath.data, ok);
  const [sharing, setSharing] = useState(false);
  // Nadie escanea su propia pantalla: el QR se pasa a la app del banco con el menú de compartir.
  const toBank = async () => {
    setSharing(true);
    try {
      // Se relee la ruta justo antes: si el conductor cambió o quitó su QR, no se comparte uno viejo.
      const path = (await qrPath.refetch({ throwOnError: true })).data; // si la relectura falla salta al catch: no se comparte
      if (!path) return Alert.alert('El QR ya no está disponible', 'Pídele a tu conductor que te lo muestre o paga en efectivo.');
      if (!(await shareQr(await getQrImage(path)))) Alert.alert('No se pudo abrir el menú de compartir', 'Escanea el QR desde otro teléfono o paga en efectivo.');
    } catch (e) {
      Alert.alert('No pudimos pasar el QR a tu banco', rideErrorMessage(e));
    } finally {
      setSharing(false);
    }
  };
  // Al salir se suelta el destino, tambien si el viaje se cerro porque ya figuraba calificado en el servidor.
  const endedId = ok ? ride?.id : undefined;
  useEffect(() => (endedId ? () => setDestination(null) : undefined), [endedId, setDestination]);
  // Cerrar = marcar el viaje como visto; la guarda de ruta lleva a inicio al quedar sin viaje.
  const done = () => {
    if (!ride) return;
    useRideSession.getState().dismiss(ride.id);
  };
  const rate = useMutation({
    mutationFn: () => rateRide(ride!.id, stars, comment.trim()),
    onSuccess: done,
    onError: (e) => rideErrorCode(e) === 'already_rated' && done(), // ya calificado antes: nada que reintentar
  });

  if (!ok || !ride) return null;
  const finalFareCents = ride.finalFareCents;

  return (
    <View style={styles.root}>
      <RideMap origin={origin} destination={destination} route routeColor={theme.colors.text} panel={0.5} kind={ride.kind} />
      <MapSheet
        avoidKeyboard
        footer={
          <>
            {rate.isError && (
              <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger}>
                {rideErrorMessage(rate.error)}
              </Text>
            )}
            <Button label="Enviar calificación" loading={rate.isPending} disabled={stars === 0} onPress={() => { hapticSoft(); rate.mutate(); }} />
            <Button label="Omitir" variant="text" disabled={rate.isPending} onPress={done} />
          </>
        }
      >
        <Text variant="title20" accessibilityRole="header">
          Llegaste a tu destino
        </Text>
        <View style={styles.pay} accessible accessibilityLabel={`${finalFareCents === null ? 'Paga' : `Paga ${formatMoney(finalFareCents)}`} al conductor${qrPath.data ? ', en efectivo o por QR' : ', en efectivo'}`}>
          <Text variant="body14" muted>{qrPath.data ? 'Paga en efectivo o por QR' : 'Paga en efectivo'}</Text>
          <Text variant="amount56" maxFontSizeMultiplier={1.1} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.amount}>
            {finalFareCents === null ? '—' : formatMoney(finalFareCents)}
          </Text>
        </View>
        {qrPath.isError && (
          <View style={styles.qr}>
            <Text variant="body14" color={theme.colors.danger}>{rideErrorMessage(qrPath.error)}</Text>
            <Button label="Reintentar" variant="secondary" onPress={() => void qrPath.refetch()} />
          </View>
        )}
        {!!qrPath.data && (
          <View style={styles.qr}>
            <Text variant="title18">Paga con el QR de tu conductor</Text>
            <QrView path={qrPath.data} size={Math.min(width - 2 * theme.size.screenPadding - 32, 260)} />
            <Button label="Pasar a mi banco" variant="secondary" loading={sharing} disabled={!qrImg.data} onPress={() => void toBank()} />
          </View>
        )}
        <Text variant="body14" muted>
          {qrPath.data ? 'Vyro no confirma el pago: muéstrale el comprobante a tu conductor.' : 'Vyro no procesa ni confirma pagos: paga directo a tu conductor.'}
        </Text>
        <View style={styles.rate}>
          <Text variant="title18">¿Cómo estuvo tu viaje?</Text>
          <Text variant="body14" muted>
            Conductor: <Text variant="body14Medium">{driver.name}</Text>
          </Text>
          <RatingStars value={stars} onChange={setStars} />
        </View>
        <TextField label="Comentario (opcional)" value={comment} onChangeText={setComment} maxLength={200} multiline />
      </MapSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  pay: { alignItems: 'center', gap: theme.spacing['2xs'] },
  amount: { color: theme.colors.primary },
  qr: { gap: theme.spacing.sm, alignItems: 'center' },
  rate: { gap: theme.spacing['2xs'] },
});
