import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { Countdown, useCountdown } from '@/components/driver/Countdown';
import { useDriverPhaseGuard } from '@/lib/driverFlow';
import { formatMoney } from '@/lib/money';
import { useDriverLocal, useDriverPhase } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

const CANCEL_MSG = 'Tu oferta sigue activa. Si el pasajero la acepta, el viaje te quedará asignado y te llevaremos a él.';

export default function Esperando() {
  const ok = useDriverPhaseGuard(['waiting']);
  const { offer } = useDriverPhase();
  if (!ok || !offer) return null;
  return <EsperandoView key={offer.id} rideId={offer.rideId} offered={offer.priceCents} expiresAt={offer.expiresAt} />;
}

function EsperandoView({ rideId, offered, expiresAt }: { rideId: string; offered: number; expiresAt: number }) {
  const insets = useSafeAreaInsets();
  const ignore = useDriverLocal((s) => s.ignore);
  const cancel = useCallback(() => ignore(rideId), [ignore, rideId]);
  const left = useCountdown(useState(() => Math.max(0, expiresAt - Date.now()))[0], () => {}); // al vencer, useMyOffer la oculta y la fase vuelve sola
  const ask = useCallback(
    () =>
      Alert.alert('¿Volver al inicio?', CANCEL_MSG, [
        { text: 'Seguir esperando', style: 'cancel' },
        { text: 'Volver al inicio', onPress: cancel },
      ]),
    [cancel],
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
      <Button label="Volver al inicio" variant="secondary" onPress={ask} />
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
