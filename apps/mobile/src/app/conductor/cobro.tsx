import { useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, RatingStars, Text, TextField } from '@/components';
import { useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { formatMoney } from '@/lib/money';
import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { rateRide } from '@/lib/rides';
import { useDriverPhase, usePassenger } from '@/lib/useDriver';
import { useRideSession } from '@/lib/useRide';
import { theme } from '@/theme/theme';

export default function Cobro() {
  const ok = useDriverPhaseGuard(['completed']);
  const { ride } = useDriverPhase();
  if (!ok || !ride) return null;
  return <CobroView rideId={ride.id} passengerId={ride.passengerId} offered={ride.fareCents} />;
}

function CobroView({ rideId, passengerId, offered }: { rideId: string; passengerId: string; offered: number }) {
  const insets = useSafeAreaInsets();
  const passenger = usePassenger(passengerId).data;
  const [paid, setPaid] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  // Calificar es opcional: "Listo" sin estrellas solo cierra. Un viaje cerrado (calificado u omitido) no vuelve a esta pantalla.
  const done = () => useRideSession.getState().dismiss(rideId);
  const finish = async () => {
    if (stars === 0) return done();
    setSending(true);
    setError(undefined);
    try {
      await rateRide(rideId, stars, comment.trim());
      done();
    } catch (e) {
      const c = rideErrorCode(e);
      if (c === 'already_rated' || c === 'rating_window_closed') return done();
      setError(rideErrorMessage(e));
    } finally {
      setSending(false);
    }
  };
  useBackConfirm(paid ? 'Falta un paso' : 'Falta cobrar', paid ? 'Tienes una calificación pendiente. Termínala desde esta pantalla.' : 'Tienes un cobro pendiente. Termínalo desde esta pantalla.');
  const confirmPaid = () =>
    Alert.alert(`¿Recibiste ${formatMoney(offered)} en efectivo?`, undefined, [
      { text: 'No', style: 'cancel' },
      { text: 'Sí', onPress: () => setPaid(true) },
    ]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing['3xl'], paddingBottom: insets.bottom + theme.spacing.md }]}>
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      {!paid ? (
        <>
          <View style={styles.center}>
            <Text muted>Viaje terminado</Text>
            <Text variant="title24" accessibilityRole="header" style={styles.text}>
              Cobra {formatMoney(offered)} en efectivo
            </Text>
            <Text muted style={styles.text}>
              El pasajero te paga directo, en mano.
            </Text>
          </View>
          <Button label={`Recibí ${formatMoney(offered)}`} variant="success" onPress={confirmPaid} />
        </>
      ) : (
        <>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.rate}>
            <Text variant="title24" accessibilityRole="header">
              Califica a {passenger?.name ?? 'tu pasajero'}
            </Text>
            <RatingStars value={stars} onChange={setStars} />
            <TextField
              label="Comentario (opcional)"
              value={comment}
              onChangeText={setComment}
              multiline
              maxLength={200}
              placeholder="¿Cómo fue el viaje?"
            />
          </ScrollView>
          {!!error && <Text color={theme.colors.danger} accessibilityLiveRegion="polite">{error}</Text>}
          <Button label={stars === 0 ? 'Omitir calificación' : 'Enviar calificación'} onPress={finish} loading={sending} />
        </>
      )}
    </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding },
  flex: { flex: 1, gap: theme.spacing.md },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: theme.spacing.sm },
  text: { textAlign: 'center' },
  rate: { gap: theme.spacing.md },
});
