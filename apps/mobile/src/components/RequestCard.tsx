import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { formatMoney } from '@/lib/money';
import { theme } from '@/theme/theme';

import { Button } from './Button';
import { Chip } from './Chip';
import { Text } from './Text';

const COUNTER_BS = [1, 2, 5] as const;
const secondsLeft = (deadline: number) => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

type Props = {
  origin: string;
  destination: string;
  distanceKm: number;
  offeredCents: number;
  kind?: 'taxi' | 'moto';
  zoneLabel?: string; // p. ej. "Urbano"
  pickupDistanceM?: number; // distancia del conductor al pasajero
  pickupSurchargeCents?: number; // recargo por recoger lejos; > 0 habilita el chip de recargo por recoger lejos
  expiresAt: number; // ms epoch; el card cuenta hacia atras y llama onExpire una sola vez
  onAccept: () => void;
  onCounter: (totalCents: number) => void; // monto total ofertado (oferta + chip elegido)
  onIgnore: () => void;
  onExpire?: () => void;
};

export function RequestCard(p: Props) {
  const { expiresAt, onExpire } = p;
  const [left, setLeft] = useState(() => secondsLeft(expiresAt));
  const [pick, setPick] = useState<number | 'pickup' | null>(null); // chip elegido: +N Bs o el recargo de recogida
  const deadlineRef = useRef(expiresAt);
  const onExpireRef = useRef(onExpire);
  const firedRef = useRef(false);

  useEffect(() => {
    deadlineRef.current = expiresAt;
    firedRef.current = false;
  }, [expiresAt]);
  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    const tick = () => {
      const l = secondsLeft(deadlineRef.current);
      setLeft(l);
      if (l <= 0 && !firedRef.current) {
        firedRef.current = true;
        onExpireRef.current?.();
      }
    };
    const id = setInterval(tick, 250);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && tick());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);

  const expired = left <= 0;
  const surcharge = p.pickupSurchargeCents ?? 0;
  const effectivePick = pick === 'pickup' && surcharge <= 0 ? null : pick; // chip oculto: descarta la seleccion
  const extraCents = effectivePick === 'pickup' ? surcharge : (effectivePick ?? 0) * 100;
  const totalCents = p.offeredCents + extraCents;
  const fmtKm = (km: number) => km.toFixed(1).replace('.', ',');
  const tripText = `${fmtKm(p.distanceKm)} km`;
  const distanceText = p.pickupDistanceM !== undefined ? `A ${fmtKm(p.pickupDistanceM / 1000)} km de ti · viaje ${tripText}` : tripText;
  const tag = [p.kind === 'moto' ? 'Moto' : p.kind === 'taxi' ? 'Taxi' : null, p.zoneLabel].filter(Boolean).join(' · ');

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text variant="body14" muted>
          {distanceText}
        </Text>
        <View style={styles.timer} accessible accessibilityLabel={`Expira en ${left} segundos`}>
          {left <= 5 && !expired && (
            <MaterialCommunityIcons name="circle" size={theme.size.dot} color={theme.colors.danger} />
          )}
          <Text variant="body14Medium">{left} s</Text>
        </View>
      </View>
      {!!tag && (
        <View style={styles.place}>
          <MaterialCommunityIcons name={p.kind === 'moto' ? 'motorbike' : 'car'} size={theme.size.icon} color={theme.colors.textMuted} />
          <Text variant="body14Medium" muted>
            {tag}
          </Text>
        </View>
      )}
      <View style={styles.place}>
        <MaterialCommunityIcons name="circle-medium" size={theme.size.icon} color={theme.colors.primary} />
        <Text variant="body16Medium" style={styles.flex}>
          {p.origin}
        </Text>
      </View>
      <View style={styles.place}>
        <MaterialCommunityIcons name="map-marker" size={theme.size.icon} color={theme.colors.success} />
        <Text variant="body16" style={styles.flex}>
          {p.destination}
        </Text>
      </View>
      <View style={styles.chips}>
        {COUNTER_BS.map((n) => (
          <Chip
            key={n}
            neutral
            label={`+${n} Bs`}
            accessibilityLabel={`Contraofertar ${formatMoney((p.offeredCents + n * 100))}`}
            selected={pick === n}
            disabled={expired}
            onPress={() => setPick(pick === n ? null : n)}
          />
        ))}
        {surcharge > 0 && (
          <Chip
            neutral
            label={`Recargo por recoger lejos +${formatMoney(surcharge)}`}
            accessibilityLabel={`Contraofertar ${formatMoney(p.offeredCents + surcharge)} con recargo de recogida`}
            selected={pick === 'pickup'}
            disabled={expired}
            onPress={() => setPick(pick === 'pickup' ? null : 'pickup')}
          />
        )}
      </View>
      <Button
        label={effectivePick === null ? `Aceptar ${formatMoney(p.offeredCents)}` : `Ofertar ${formatMoney(totalCents)}`}
        disabled={expired}
        onPress={() => (effectivePick === null ? p.onAccept() : p.onCounter(totalCents))}
      />
      <Button label="Ignorar" variant="secondary" onPress={p.onIgnore} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.radii.card, padding: theme.spacing.md, gap: theme.spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timer: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  place: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md },
  flex: { flex: 1 },
});
