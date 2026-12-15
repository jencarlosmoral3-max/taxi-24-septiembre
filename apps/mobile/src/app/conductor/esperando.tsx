import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, BackHandler, StyleSheet, View } from 'react-native';

import { Button, CountdownBar, Dots, MapSheet, Text } from '@/components';
import { Countdown, useCountdown } from '@/components/driver/Countdown';
import { useSession } from '@/lib/auth';
import { getOfferedRide, withdrawOffer } from '@/lib/driver';
import type { NearbyRequest } from '@/lib/driverCore';
import { useDriverPhaseGuard } from '@/lib/driverFlow';
import { formatMoney } from '@/lib/money';
import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { RideMap } from '@/lib/rideUi';
import { driverRideKey, nearbyKey, useDriverLocal, useDriverPhase, type MyOffer } from '@/lib/useDriver';
import { placeOf } from '@/lib/useRide';
import { theme } from '@/theme/theme';

const CANCEL_MSG = 'Si dejas de esperar, retiramos tu oferta y el pasajero ya no la verá. Si ya la aceptó, te llevamos al viaje.';

export default function Esperando() {
  const ok = useDriverPhaseGuard(['waiting']);
  const { offer } = useDriverPhase();
  if (!ok || !offer) return null;
  return <EsperandoView key={offer.id} offerId={offer.id} rideId={offer.rideId} offered={offer.priceCents} expiresAt={offer.expiresAt} />;
}

function EsperandoView({ offerId, rideId, offered, expiresAt }: { offerId: string; rideId: string; offered: number; expiresAt: number }) {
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

  const cached = qc.getQueryData<NearbyRequest[]>(nearbyKey(uid))?.find((r) => r.rideId === rideId); // el pedido que se vio al ofertar: da el mapa sin otra lectura
  // Sin caché (la app se reabrió con la oferta viva) se lee el viaje: RLS lo permite por la oferta propia.
  const ride = useQuery({ queryKey: ['offered-ride', rideId], enabled: !cached, staleTime: Infinity, queryFn: () => getOfferedRide(rideId) }).data;
  const request = cached ?? (ride ? { ...ride, kind: 'taxi' as const } : undefined);
  const [total0] = useState(() => Math.max(0, expiresAt - Date.now())); // vigencia con la que se vio la oferta: la barra parte llena
  return (
    <View style={styles.root}>
      {request?.origin && request.destination && <RideMap origin={placeOf(request.origin, request.originText)!} destination={placeOf(request.destination, request.destinationText)!} route pulse panel={0.52} kind={request.kind} />}
      <MapSheet
        animateKey={offerId}
        footer={
          <>
            <CountdownBar remainingMs={left * 1000} totalMs={Math.max(total0, left * 1000)} resetKey={offerId} />
            <Button label="Dejar de esperar" variant="secondary" loading={busy} onPress={ask} />
          </>
        }
      >
        <View style={styles.status}>
          <Text variant="title20" accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.flex}>
            Esperando al pasajero
          </Text>
          <Dots />
        </View>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Text variant="body14" muted>
              Tu oferta
            </Text>
            <Text variant="amount40" maxFontSizeMultiplier={1.2}>
              {formatMoney(offered)}
            </Text>
          </View>
          <View style={styles.timer}>
            <Text variant="body14" muted>
              Vence en
            </Text>
            <Countdown left={left} variant="amount32" />
          </View>
        </View>
        {request && (
          <Text muted numberOfLines={2}>
            {request.originText} → {request.destinationText}
          </Text>
        )}
        <Text variant="body14" muted>
          {CANCEL_MSG}
        </Text>
      </MapSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  status: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: theme.spacing.sm },
  timer: { alignItems: 'flex-end' },
});
