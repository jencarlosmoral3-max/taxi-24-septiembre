import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Chip, Rise, Text } from '@/components';
import { formatMoney } from '@/lib/money';
import { rideErrorMessage } from '@/lib/rideCore';
import { useEarnings } from '@/lib/useDriver';
import { useSlow } from '@/lib/useSlow';
import { theme } from '@/theme/theme';

type Range = 'today' | 'week' | 'month';
const tripsLabel = (n: number) => `${n} ${n === 1 ? 'viaje' : 'viajes'}`;

export default function Ganancias() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [range, setRange] = useState<Range>('today');
  const { summary, loading, error, refetch } = useEarnings(range === 'month' ? 30 : 7);
  const slow = useSlow(loading);
  const total = summary?.[range === 'today' ? 'today' : 'week'] ?? { cents: 0, trips: 0 };
  const split = summary?.[range === 'today' ? 'todaySplit' : 'weekSplit'];

  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing.xs }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Volver" onPress={() => router.back()} style={styles.back}>
          <MaterialCommunityIcons name="arrow-left" size={theme.size.icon * 1.2} color={theme.colors.text} />
        </Pressable>
        <Text variant="title20" accessibilityRole="header">
          Ganancias
        </Text>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        <View style={styles.chips}>
          <Chip label="Hoy" selected={range === 'today'} onPress={() => setRange('today')} />
          <Chip label="7 días" selected={range === 'week'} onPress={() => setRange('week')} />
          <Chip label="30 días" selected={range === 'month'} onPress={() => setRange('month')} />
        </View>
        <View style={styles.total} accessible accessibilityLabel={`Total ${formatMoney(total.cents)}, ${tripsLabel(total.trips)}`}>
          <Text variant="amount56" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>{formatMoney(total.cents)}</Text>
          <Text variant="body14" muted>{tripsLabel(total.trips)}</Text>
        </View>

        {!!split && total.trips > 0 && (
          <View style={styles.list}>
            <Row title="En efectivo" sub={tripsLabel(split.cash.trips)} cents={split.cash.cents} />
            <Row title="Por QR" sub={tripsLabel(split.qr.trips)} cents={split.qr.cents} />
            <Row title="Sin registrar" sub={tripsLabel(split.none.trips)} cents={split.none.cents} />
            <Text variant="body14" muted>
              Es lo que tú marcaste al cobrar. Vyro no confirma pagos con el banco.
            </Text>
          </View>
        )}

        {loading && <ActivityIndicator color={theme.colors.primary} />}
        {loading && slow && (
          <>
            <Text muted>Esto tarda más de lo normal. Revisa tu conexión.</Text>
            <Button label="Reintentar" onPress={() => refetch()} />
          </>
        )}
        {!summary && !loading && (
          <View style={styles.list}>
            <Text muted>{rideErrorMessage(error)}</Text>
            <Button label="Reintentar" onPress={() => refetch()} />
          </View>
        )}
        {!!summary && (
          <View style={styles.list}>
            {range === 'today' ? (
              summary.todayRides.length === 0 ? (
                <Text muted>Aún no tienes viajes hoy.</Text>
              ) : (
                summary.todayRides.map((t, i) => (
                  <Row key={t.id} index={i} title={`${t.from} → ${t.to}`} sub={new Date(t.at).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })} cents={t.cents} />
                ))
              )
            ) : (
              summary.days.map((d, i) => <Row key={d.label} index={i} title={d.label} sub={tripsLabel(d.trips)} cents={d.cents} />)
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Row({ title, sub, cents, index = 0 }: { title: string; sub: string; cents: number; index?: number }) {
  return (
    <Rise index={index}>
    <View style={styles.row} accessible accessibilityLabel={`${title}, ${sub}, ${formatMoney(cents)}`}>
      <View style={styles.flex}>
        <Text variant="body16Medium" numberOfLines={2}>
          {title}
        </Text>
        <Text variant="body14" muted>
          {sub}
        </Text>
      </View>
      <Text variant="amount20">{formatMoney(cents)}</Text>
    </View>
    </Rise>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, paddingHorizontal: theme.spacing.xs },
  back: { width: theme.size.touchMin, height: theme.size.touchMin, alignItems: 'center', justifyContent: 'center' },
  content: { padding: theme.size.screenPadding, gap: theme.spacing.md },
  chips: { flexDirection: 'row', gap: theme.spacing.sm },
  total: { paddingVertical: theme.spacing.xs },
  list: { gap: theme.spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  flex: { flex: 1 },
});
