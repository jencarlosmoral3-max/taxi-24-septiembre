import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, PixelRatio, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, RatingStars, Text, TextField } from '@/components';
import { QrView } from '@/components/QrView';
import { useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { formatMoney } from '@/lib/money';
import { declarePayment, flushPayments, useMyQr } from '@/lib/qr';
import { canDeclareQr, qrSide, qrState, type PaymentMethod } from '@/lib/qrCore';
import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { useSlow } from '@/lib/useSlow';
import { rateRide } from '@/lib/rides';
import { useDriverPhase, usePassenger } from '@/lib/useDriver';
import { useRideSession } from '@/lib/useRide';
import { usePendingPayments } from '@/store/pendingPayments';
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
  const myQr = useMyQr();
  const qr = myQr.data;
  const st = qrState(myQr);
  const { width, height } = useWindowDimensions();
  const qrSize = qrSide(width, height, PixelRatio.getFontScale(), insets.top, insets.bottom); // cálculo en qrCore: cabe sin desplazar
  const unsent = usePendingPayments((s) => rideId in s.items);
  const unsentSlow = useSlow(unsent); // el aviso solo si el envío tarda o falló
  useEffect(() => void flushPayments(), []); // reenvía cobros que quedaron sin red
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  // Calificar es opcional: "Listo" sin estrellas solo cierra. Un viaje cerrado (calificado u omitido) no vuelve a esta pantalla.
  const done = () => useRideSession.getState().dismiss(rideId);
  // Se guarda la respuesta y se sigue: sin red el cobro se reenvía solo (ver lib/qr.ts) y nunca se da por registrado antes de tiempo.
  const declare = (m: PaymentMethod) => {
    declarePayment(rideId, m);
    setPaid(true);
  };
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
  useBackConfirm(paid ? 'Falta un paso' : 'Falta cobrar', paid ? 'Califica al pasajero u omite la calificación para terminar.' : 'Tienes un cobro pendiente. Termínalo desde esta pantalla.');

  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing['3xl'], paddingBottom: insets.bottom + theme.spacing.md }]}>
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      {!paid ? (
        <>
          <ScrollView contentContainerStyle={styles.collect} showsVerticalScrollIndicator={false}>
            <Text muted>Viaje terminado</Text>
            <Text variant="title24" accessibilityRole="header" style={styles.text}>
              Cobra {formatMoney(offered)}
            </Text>
            {qr ? (
              <>
                <QrView path={qr.path} size={qrSize} />
                <Text variant="body14" muted style={styles.text}>
                  Revisa el pago en tu banco: Vyro no lo confirma.
                </Text>
              </>
            ) : st === 'loading' ? (
              <Text muted style={styles.text}>Cargando tu QR…</Text>
            ) : st === 'error' ? (
              <>
                <Text variant="body14" color={theme.colors.danger} style={styles.text}>{rideErrorMessage(myQr.error)}</Text>
                <Button label="Reintentar" variant="secondary" onPress={() => void myQr.refetch()} />
              </>
            ) : (
              <>
                <Text muted style={styles.text}>
                  El pasajero te paga directo, en mano.
                </Text>
                <Text variant="body14" muted style={styles.text}>
                  Para cobrar también por QR, súbelo en Perfil.
                </Text>
              </>
            )}
          </ScrollView>
          {canDeclareQr(st) && <Button label="Recibí por QR" variant="success" onPress={() => declare('qr')} />}
          <Button label="Recibí en efectivo" variant={canDeclareQr(st) ? 'secondary' : 'success'} onPress={() => declare('cash')} />
        </>
      ) : (
        <>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.rate}>
            {unsent && unsentSlow && (
              <Text variant="body14" muted accessibilityLiveRegion="polite">
                Guardamos tu respuesta del cobro. Se enviará cuando haya conexión.
              </Text>
            )}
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
  collect: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: theme.spacing.sm, paddingVertical: theme.spacing.md },
  text: { textAlign: 'center' },
  rate: { gap: theme.spacing.md },
});
