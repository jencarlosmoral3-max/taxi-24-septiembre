import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet, Button, Chip, MoneyField, Text } from '@/components';
import { Countdown, useCountdown } from '@/components/driver/Countdown';
import { makeOffer } from '@/lib/driver';
import type { NearbyRequest } from '@/lib/driverCore';
import { useBackConfirm, useDriverPhaseGuard } from '@/lib/driverFlow';
import { KIND_LABEL, ZONE_LABEL } from '@/lib/labels';
import { formatMoney } from '@/lib/money';
import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { RideMap } from '@/lib/rideUi';
import { useSession } from '@/lib/auth';
import { heartbeatNow, nearbyKey, useDriverLocal, useDriverPhase } from '@/lib/useDriver';
import { placeOf } from '@/lib/useRide';
import { theme } from '@/theme/theme';

const noop = () => {};
const COUNTER_BS = [1, 2, 5] as const;
type ExtraChoice = number | 'pickup' | null; // chip elegido: +N Bs o el recargo de recogida
const MAP_HEIGHT = 0.3; // fraccion de la pantalla para el mapa

export default function Solicitud() {
  const ok = useDriverPhaseGuard(['incoming']);
  const { request, requestAt } = useDriverPhase();
  if (!ok || !request) return null;
  return <SolicitudCard key={request.rideId} request={request} receivedAt={requestAt} />; // una por pedido: el contador arranca con cada uno
}

function SolicitudCard({ request, receivedAt }: { request: NearbyRequest; receivedAt: number }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const qc = useQueryClient();
  const uid = useSession()?.user.id;
  const ignoreRide = useDriverLocal((s) => s.ignore);
  const ignore = () => ignoreRide(request.rideId);
  const [extraBs, setExtraBs] = useState<ExtraChoice>(null);
  const [sheet, setSheet] = useState(false);
  const [custom, setCustom] = useState<number | null>(null);
  const [customError, setCustomError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false); // oferta enviada: no se permite otra mientras la guarda no lleve a "esperando"
  const [error, setError] = useState<string>();
  const sendGuard = useRef(false); // ref: un doble toque no crea dos ofertas (el estado llega tarde)
  // Segundos del servidor (expires_in_s), sin depender del reloj del telefono. Al llegar a 0 se muestra "Pedido vencido" y se relee la lista: el servidor excluye los vencidos y respeta las tarifas subidas.
  // Los segundos son de cuando llego la lectura (dataUpdatedAt): se descuenta la edad de la cache y se reajusta con cada lectura nueva.
  // eslint-disable-next-line react-hooks/purity -- edad de la lectura respecto a ahora
  const left = useCountdown(Math.max(0, request.expiresInS * 1000 - (Date.now() - receivedAt)), noop, receivedAt);
  useBackConfirm('¿Ignorar esta solicitud?', 'Dejarás de ver este pedido.', 'Ignorar', ignore);

  const fare = request.fareCents;
  const surcharge = request.pickupSurchargeCents;
  const offer = async (cents: number, fromSheet = false) => {
    if (sendGuard.current) return;
    sendGuard.current = true;
    setSending(true);
    setError(undefined);
    try {
      try {
        await makeOffer(request.rideId, cents);
      } catch (e) {
        // El servidor ya nos dio por fuera de linea (latido viejo): se reenvia la posicion y se reintenta una vez.
        if (rideErrorCode(e) !== 'driver_offline' || !(await heartbeatNow())) throw e;
        await makeOffer(request.rideId, cents);
      }
      // La fase se decide por la base: se relee y la guarda lleva a "esperando".
      void Promise.all([qc.refetchQueries({ queryKey: ['driver-offer', uid] }), qc.invalidateQueries({ queryKey: nearbyKey(uid) })]);
      setSheet(false);
      setSent(true);
    } catch (e) {
      const code = rideErrorCode(e);
      const msg = code === 'documents_expired' ? 'Tu SOAT o tu inspección vehicular venció. Escribe al sindicato para actualizarlos.' : rideErrorMessage(e);
      if (fromSheet) setCustomError(msg); // el sheet sigue abierto con el error
      else setError(msg);
      if (code === 'ride_not_open' || code === 'vehicle_kind_mismatch') ignore(); // ya no se puede ofertar a este pedido
    } finally {
      sendGuard.current = false;
      setSending(false);
    }
  };
  const total = fare + (extraBs === 'pickup' ? surcharge : (extraBs ?? 0) * 100);
  const timeUp = left <= 0;
  const expired = timeUp || sending || sent;
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 10_000); // si la relectura no llega (sin red) el botón no queda bloqueado para siempre
    return () => clearTimeout(t);
  }, [sent]);
  useEffect(() => {
    if (timeUp) qc.invalidateQueries({ queryKey: nearbyKey(uid) });
  }, [timeUp, qc, uid]);
  // El servidor permite hasta 5x; el tope cliente (2x tarifa + recargo) evita errores de tipeo.
  const maxOffer = (fare + surcharge) * 2;
  const counters = COUNTER_BS.filter((n) => fare + n * 100 <= maxOffer);
  const sendCustom = () => {
    if (!custom || custom < fare) return setCustomError(`La contraoferta debe ser de ${formatMoney(fare)} o más`);
    if (custom > maxOffer) return setCustomError(`Tu oferta no puede pasar de ${formatMoney(maxOffer)}.`);
    offer(custom, true);
  };

  return (
    <View style={styles.root}>
      <View style={{ height: height * MAP_HEIGHT }}>
        <RideMap origin={placeOf(request.origin, request.originText)!} destination={placeOf(request.destination, request.destinationText)!} route panel={0} kind={request.kind} />
      </View>
      <View style={[styles.body, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.row}>
            <Text variant="title20" accessibilityRole="header">
              Nuevo pedido
            </Text>
            <View style={styles.timer} accessible={false}>
              <MaterialCommunityIcons name="timer-outline" size={theme.size.icon} color={left <= 5 ? theme.colors.danger : theme.colors.textMuted} />
              <Countdown left={left} color={left <= 5 ? theme.colors.danger : undefined} />
            </View>
          </View>
          {timeUp && (
            <Text variant="body16Medium" color={theme.colors.danger} accessibilityLiveRegion="assertive">
              Pedido vencido
            </Text>
          )}
          <View style={styles.card}>
            <Text variant="body16Medium" color={theme.colors.primary}>
              A {(request.distanceM / 1000).toFixed(1).replace('.', ',')} km de ti{surcharge > 0 ? ` · recargo +${formatMoney(surcharge)}` : ''}
            </Text>
            <View style={styles.place}>
              <MaterialCommunityIcons name={request.kind === 'moto' ? 'motorbike' : 'car'} size={theme.size.icon} color={theme.colors.textMuted} />
              <Text variant="body14Medium" muted>
                {KIND_LABEL[request.kind]} · {ZONE_LABEL[request.zone]}
              </Text>
            </View>
            <View style={styles.place}>
              <MaterialCommunityIcons name="circle-medium" size={theme.size.icon} color={theme.colors.primary} />
              <Text variant="title18" style={styles.flex}>
                {request.originText}
              </Text>
            </View>
            <View style={styles.place}>
              <MaterialCommunityIcons name="map-marker" size={theme.size.icon} color={theme.colors.success} />
              <Text variant="title18" style={styles.flex}>
                {request.destinationText}
              </Text>
            </View>
            <View style={styles.fare}>
              <Text variant="body14" muted>
                El pasajero ofrece
              </Text>
              <Text variant="amount32">{formatMoney(fare)}</Text>
            </View>
          </View>

          {!!request.comment && <Text muted>Comentario: {request.comment}</Text>}
          <Text variant="body14Medium" muted>
            O contraoferta
          </Text>
          <View style={styles.chips}>
            {surcharge > 0 && (
              <Chip
                neutral
                label={`Recargo por recoger lejos +${formatMoney(surcharge)}`}
                accessibilityLabel={`Contraofertar ${formatMoney(fare + surcharge)} con recargo de recogida`}
                selected={extraBs === 'pickup'}
                disabled={expired}
                onPress={() => setExtraBs(extraBs === 'pickup' ? null : 'pickup')}
              />
            )}
            {counters.map((n) => (
              <Chip
                key={n}
                neutral
                label={`+${n} Bs`}
                accessibilityLabel={`Contraofertar ${formatMoney(fare + n * 100)}`}
                selected={extraBs === n}
                disabled={expired}
                onPress={() => setExtraBs(extraBs === n ? null : n)}
              />
            ))}
            <Chip
              neutral
              label="Otro monto"
              disabled={expired}
              onPress={() => {
                setCustom(total);
                setCustomError(undefined);
                setSheet(true);
              }}
            />
          </View>
        </ScrollView>

        <View style={styles.actions}>
          {!!error && <Text color={theme.colors.danger} accessibilityLiveRegion="polite">{error}</Text>}
          <Button
            label={extraBs === null ? `Aceptar ${formatMoney(fare)}` : `Ofertar ${formatMoney(total)}`}
            loading={sending}
            disabled={expired}
            onPress={() => offer(total)}
          />
          <Button label="Ignorar" variant="secondary" disabled={sending} onPress={ignore} />
        </View>
      </View>

      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title="Tu oferta">
        {timeUp && (
          <Text variant="body16Medium" color={theme.colors.danger} accessibilityLiveRegion="assertive">
            Pedido vencido
          </Text>
        )}
        <MoneyField
          label="Monto en Bs"
          valueCents={custom}
          onChangeCents={(c) => {
            setCustom(c);
            setCustomError(undefined);
          }}
          error={customError}
        />
        <Button label="Enviar oferta" loading={sending} disabled={expired} onPress={sendCustom} />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  body: { flex: 1, paddingHorizontal: theme.size.screenPadding, paddingTop: theme.spacing.md, gap: theme.spacing.sm },
  scroll: { gap: theme.spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timer: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing['2xs'] },
  card: { gap: theme.spacing.md, padding: theme.spacing.lg, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface },
  place: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  flex: { flex: 1 },
  fare: { gap: theme.spacing['2xs'], paddingTop: theme.spacing.sm, borderTopWidth: 1, borderTopColor: theme.colors.border },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  actions: { gap: theme.spacing.xs },
});
