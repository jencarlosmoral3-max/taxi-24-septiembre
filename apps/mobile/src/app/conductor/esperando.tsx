import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { Countdown, useCountdown } from '@/components/driver/Countdown';
import { useSession } from '@/lib/auth';
import { withdrawOffer } from '@/lib/driver';
import { useDriverPhaseGuard } from '@/lib/driverFlow';
import { formatMoney } from '@/lib/money';
import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { driverRideKey, useDriverLocal, useDriverPhase, type MyOffer } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

const CANCEL_MSG = 'Si dejas de esperar, retiramos tu oferta y el pasajero ya no la verá. Si ya la aceptó, te llevamos al viaje.';

export default function Esperando() {
  const ok = useDriverPhaseGuard(['waiting']);
  const { offer } = useDriverPhase();
  if (!ok || !offer) return null;
  return <EsperandoView key={offer.id} offerId={offer.id} rideId={offer.rideId} offered={offer.priceCents} expiresAt={offer.expiresAt} />;
}

function EsperandoView({ offerId, rideId, offered, expiresAt }: { offerId: string; rideId: string; offered: number; expiresAt: number }) {
  const insets = useSafeAreaInsets();
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const ignore = useDriverLocal((s) => s.ignore);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false); // ref: dos toques seguidos no se cuelan antes de que React pinte `busy`
  const left = useCountdown(useState(() => Math.max(0, expiresAt - Date.now()))[0], () => {}); // al vencer, useMyOffer la oculta y la fase vuelve sola
  const withdraw = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    const offerKey = ['driver-offer', uid];
    let unknown = false; // sin código de negocio no se sabe si el servidor llegó a retirarla
    try {
      await withdrawOffer(offerId);
      await qc.cancelQueries({ queryKey: offerKey }); // una lectura en vuelo de antes del retiro no debe devolver la oferta
      qc.setQueryData<MyOffer | null>(offerKey, (o) => (o && o.id === offerId ? null : o)); // solo esta oferta
      ignore(rideId); // el pedido que dejó no vuelve a aparecer como nuevo
    } catch (e) {
      // offer_accepted: el viaje ya es suyo, no se oculta; la relectura y la guarda lo llevan a recoger. Sin código (red): no se sabe, la relectura lo aclara.
      const code = rideErrorCode(e);
      unknown = !code;
      if (code === 'offer_accepted') Alert.alert('El pasajero aceptó tu oferta', rideErrorMessage(e));
      else if (code) Alert.alert('No se pudo retirar la oferta', rideErrorMessage(e));
      else Alert.alert('No se pudo retirar la oferta', 'No pudimos confirmar si se retiró tu oferta. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      inflight.current = false;
      setBusy(false);
      void qc.refetchQueries({ queryKey: driverRideKey(uid) }); // sin esperar: con red lenta el botón no queda en carga
      void qc.refetchQueries({ queryKey: offerKey }).then(() => {
        if (unknown && qc.getQueryData<MyOffer | null>(offerKey) === null) ignore(rideId); // sí se retiró: el pedido no vuelve como nuevo
      });
    }
  }, [offerId, rideId, uid, qc, ignore]);
  const ask = useCallback(
    () =>
      Alert.alert('¿Dejar de esperar?', CANCEL_MSG, [
        { text: 'Seguir esperando', style: 'cancel' },
        { text: 'Dejar de esperar', onPress: () => void withdraw() },
      ]),
    [withdraw],
  );
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        ask();
        return true;
      });
      return () => sub.remove();
    }, [ask]),
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing['3xl'], paddingBottom: insets.bottom + theme.spacing.md }]}>
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text variant="title24" accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.text}>
          Esperando al pasajero
        </Text>
        <Text muted style={styles.text}>
          El pasajero está viendo tu oferta.
        </Text>
        <View style={styles.card}>
          <Text variant="body14" muted>
            Tu oferta
          </Text>
          <Text variant="amount32">{formatMoney(offered)}</Text>
          <View style={styles.timer}>
            <Text muted>Vence en </Text>
            <Countdown left={left} />
          </View>
        </View>
      </View>
      <Text muted style={styles.text}>
        {CANCEL_MSG}
      </Text>
      <Button label="Dejar de esperar" variant="secondary" loading={busy} onPress={ask} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding },
  center: { flex: 1, alignItems: 'center', gap: theme.spacing.md },
  text: { textAlign: 'center' },
  card: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: theme.spacing['2xs'],
    marginTop: theme.spacing.md,
    padding: theme.spacing.lg,
    borderRadius: theme.radii.card,
    backgroundColor: theme.colors.surface,
  },
  timer: { flexDirection: 'row', alignItems: 'center' },
});
