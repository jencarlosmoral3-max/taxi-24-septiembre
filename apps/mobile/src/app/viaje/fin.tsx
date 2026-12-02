import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, RatingStars, Text, TextField } from '@/components';
import { formatMoney } from '@/lib/money';
import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { useHardwareBack, useRideGuard } from '@/lib/rideUi';
import { rateRide } from '@/lib/rides';
import { useActiveRide, useRideSession, useTripDriver, DRIVER_PLACEHOLDER } from '@/lib/useRide';
import { useTripDraft } from '@/store/tripDraft';
import { theme } from '@/theme/theme';

const noop = () => {};

export default function Fin() {
  const insets = useSafeAreaInsets();
  const { ride } = useActiveRide();
  const driverQ = useTripDriver(ride?.driverId, ride?.vehicleId);
  const driver = driverQ.data ?? DRIVER_PLACEHOLDER;
  const setDestination = useTripDraft((s) => s.setDestination);
  const ok = useRideGuard(['completed']);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  useHardwareBack(noop);

  // Cerrar = marcar el viaje como visto; la guarda de ruta lleva a inicio al quedar sin viaje.
  const done = () => {
    if (!ride) return;
    setDestination(null);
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
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing.xl, paddingBottom: insets.bottom + theme.spacing.md }]}>
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text variant="title24" accessibilityRole="header">
          Llegaste a tu destino
        </Text>
        <View style={styles.pay} accessible accessibilityLabel={finalFareCents === null ? 'Paga en efectivo al conductor' : `Paga ${formatMoney(finalFareCents)} en efectivo al conductor`}>
          <Text muted>Paga en efectivo</Text>
          <Text variant="amount32" maxFontSizeMultiplier={1.3} style={styles.amount}>
            {finalFareCents === null ? '—' : formatMoney(finalFareCents)}
          </Text>
        </View>
        <Text>
          Conductor: <Text variant="body16Medium">{driver.name}</Text>
        </Text>
        <Text variant="title18">¿Cómo estuvo tu viaje?</Text>
        <RatingStars value={stars} onChange={setStars} />
        <TextField label="Comentario (opcional)" value={comment} onChangeText={setComment} maxLength={200} multiline />
      </ScrollView>
      <View style={styles.actions}>
        {rate.isError && (
          <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger}>
            {rideErrorMessage(rate.error)}
          </Text>
        )}
        <Button label="Enviar calificación" loading={rate.isPending} disabled={stars === 0} onPress={() => rate.mutate()} />
        <Button label="Omitir" variant="secondary" disabled={rate.isPending} onPress={done} />
      </View>
    </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: theme.size.screenPadding, gap: theme.spacing.md },
  pay: { alignItems: 'center', gap: theme.spacing['2xs'], padding: theme.spacing.lg, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  amount: { color: theme.colors.primary },
  actions: { gap: theme.spacing.sm, paddingHorizontal: theme.size.screenPadding, paddingTop: theme.spacing.xs },
});
