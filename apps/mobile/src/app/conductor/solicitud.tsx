import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Switch, View } from 'react-native';

import { BottomSheet, Button, CountdownBar, MapSheet, MoneyField, Text } from '@/components';
import { usePressScale } from '@/components/usePressScale';
import { Countdown, useCountdown } from '@/components/driver/Countdown';
import { makeOffer } from '@/lib/driver';
import { hapticSoft } from '@/lib/haptics';
import { reanchorOffer, type NearbyRequest, type OfferAnchor } from '@/lib/driverCore';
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

export default function Solicitud() {
  const ok = useDriverPhaseGuard(['incoming']);
  const { request, requestAt } = useDriverPhase();
  if (!ok || !request) return null;
  return <SolicitudCard key={request.rideId} request={request} receivedAt={requestAt} />; // una por pedido: el contador arranca con cada uno
}

function SolicitudCard({ request, receivedAt }: { request: NearbyRequest; receivedAt: number }) {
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

  const late = left <= 5;
  // Ancla de la barra: se reancla solo si el servidor cambia la vigencia (más de 2 s); la relectura cada 5 s no la mueve.
  const [anchor, setAnchor] = useState<OfferAnchor>();
  const anchorNow = reanchorOffer(anchor, receivedAt + request.expiresInS * 1000, receivedAt);
  if (anchorNow !== anchor) setAnchor(anchorNow);
  useEffect(() => {
    if (timeUp) AccessibilityInfo.announceForAccessibility('Pedido vencido'); // el Countdown se desmonta al vencer: iOS no tiene live regions
  }, [timeUp]);
  return (
    <View style={styles.root}>
      <RideMap origin={placeOf(request.origin, request.originText)!} destination={placeOf(request.destination, request.destinationText)!} route pulse panel={0.66} kind={request.kind} />
      <MapSheet
        animateKey={request.rideId}
        footer={
          <>
            <CountdownBar remainingMs={left * 1000} totalMs={anchorNow.totalMs} resetKey={anchorNow.gen} />
            {!!error && (
              <Text color={theme.colors.danger} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}
            <Button
              label={extraBs === null ? `Aceptar ${formatMoney(fare)}` : `Ofertar ${formatMoney(total)}`}
              variant="success"
              loading={sending}
              disabled={expired}
              onPress={() => {
                hapticSoft();
                offer(total);
              }}
            />
            <Button label="Ignorar" variant="text" disabled={sending} onPress={ignore} />
          </>
        }
      >
        <View style={styles.head}>
          <View style={styles.flex}>
            <Text variant="body14" muted accessibilityRole="header">
              Nuevo pedido · a {(request.distanceM / 1000).toFixed(1).replace('.', ',')} km
            </Text>
            <Text variant="amount40" maxFontSizeMultiplier={1.2}>
              {formatMoney(fare)}
            </Text>
          </View>
          <View accessible={false}>
            {timeUp ? (
              <Text variant="body16Medium" color={theme.colors.danger} accessibilityLiveRegion="assertive">
                Pedido vencido
              </Text>
            ) : (
              <Countdown left={left} variant="amount32" color={late ? theme.colors.danger : undefined} />
            )}
          </View>
        </View>

        <View style={styles.route}>
          <View style={styles.rail} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.dot} />
            <View style={styles.line} />
            <MaterialCommunityIcons name="map-marker" size={theme.size.icon - 4} color={theme.colors.text} />
          </View>
          <View style={styles.flex}>
            <Text variant="body16Medium" numberOfLines={2} accessibilityLabel={`Recogida: ${request.originText}`}>
              {request.originText}
            </Text>
            <Text variant="body16Medium" numberOfLines={2} style={styles.dest} accessibilityLabel={`Destino: ${request.destinationText}`}>
              {request.destinationText}
            </Text>
          </View>
          <Text variant="body14" muted style={styles.meta}>
            {KIND_LABEL[request.kind]}
            {'\n'}
            {ZONE_LABEL[request.zone]}
          </Text>
        </View>
        {!!request.comment && <Text muted>Comentario: {request.comment}</Text>}

        <View style={styles.counter}>
          <Text variant="body14" muted numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.counterLabel}>
            Contraofertar
          </Text>
          {counters.map((n) => (
            <Bump key={n} label={`+${n}`} accessibilityLabel={`Contraofertar ${formatMoney(fare + n * 100)}`} selected={extraBs === n} disabled={expired} onPress={() => setExtraBs(extraBs === n ? null : n)} />
          ))}
          <Bump
            label="Otro"
            accessibilityLabel="Contraofertar otro monto"
            disabled={expired}
            onPress={() => {
              setCustom(total);
              setCustomError(undefined);
              setSheet(true);
            }}
          />
        </View>
        {surcharge > 0 && (
          <View style={styles.toggle}>
            <Text variant="body14" muted style={styles.flex}>
              Recargo por recoger lejos +{formatMoney(surcharge)}
            </Text>
            <Switch
              accessibilityLabel={`Contraofertar ${formatMoney(fare + surcharge)} con recargo de recogida`}
              value={extraBs === 'pickup'}
              disabled={expired}
              onValueChange={(on) => setExtraBs(on ? 'pickup' : null)}
              trackColor={{ false: theme.colors.border, true: theme.colors.successStrong }}
              thumbColor={theme.colors.text}
            />
          </View>
        )}
      </MapSheet>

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

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Botón de contraoferta: llena el ancho que le toca; el elegido lleva borde blanco.
function Bump({ label, accessibilityLabel, selected, disabled, onPress }: { label: string; accessibilityLabel: string; selected?: boolean; disabled?: boolean; onPress: () => void }) {
  const press = usePressScale();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={[styles.bump, selected && styles.bumpOn, disabled && styles.bumpOff, press.style]}
    >
      <Text variant="body16Medium" color={disabled ? theme.colors.textMuted : undefined} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: theme.spacing.sm },
  route: { flexDirection: 'row', alignItems: 'stretch', gap: theme.spacing.sm },
  rail: { alignItems: 'center', paddingVertical: theme.spacing.xs },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.primary },
  line: { flex: 1, width: 2, marginVertical: 3, backgroundColor: theme.colors.border },
  dest: { marginTop: theme.spacing['2xs'] },
  meta: { alignSelf: 'center', textAlign: 'right' },
  counter: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  counterLabel: { width: 108 },
  bump: {
    flex: 1,
    minHeight: theme.size.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radii.field,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.surface2,
  },
  bumpOn: { borderColor: theme.colors.text },
  bumpOff: { opacity: 0.5 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: theme.size.touchMin },
});
