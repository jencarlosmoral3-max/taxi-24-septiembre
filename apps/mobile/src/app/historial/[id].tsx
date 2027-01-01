import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, RatingStars, Text, TripRoute } from '@/components';
import { CommonScreen, Field, Group } from '@/components/CommonScreen';
import { formatDateTime, paymentLabel, tripDate, tripStatus } from '@/lib/commonExtras';
import { formatMoney } from '@/lib/money';
import { closeText } from '@/lib/rideCore';
import { useTripDriver } from '@/lib/useRide';
import { useMyStars, useTrips } from '@/lib/useTrips';
import { useAppMode } from '@/store/appMode';
import { theme } from '@/theme/theme';

export default function DetalleViaje() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const trips = useTrips();
  const asDriver = useAppMode((s) => s.mode) === 'driver';
  const t = trips.data?.find((x) => x.id === id);
  const driver = useTripDriver(asDriver ? undefined : t?.driver_id, t?.vehicle_id).data;
  const stars = useMyStars(t?.id).data ?? null;

  if (!t) {
    return (
      <CommonScreen title="Detalle del viaje" footer={<Button label="Ver mi historial" variant="secondary" onPress={() => router.replace('/historial')} />}>
        <Text muted>{trips.isPending ? 'Cargando…' : 'No encontramos este viaje. Puede que ya no esté disponible.'}</Text>
      </CommonScreen>
    );
  }
  const st = tripStatus(t.status, t.cancel_reason);
  const reason = closeText(t.status, t.cancel_reason);
  return (
    <CommonScreen title="Detalle del viaje" footer={<Button label="Reportar un problema" variant="secondary" onPress={() => router.push('/soporte')} />}>
      <View style={styles.top}>
        {t.final_fare_cents !== null && <Text variant="amount40">{formatMoney(t.final_fare_cents)}</Text>}
        <Text variant="body14Medium" color={st.ok ? theme.colors.success : theme.colors.danger}>
          {st.label}
        </Text>
        <Text variant="body14" muted>
          {formatDateTime(tripDate(t))}
          {t.status === 'completed' ? ` · ${paymentLabel(t.payment_method)}` : ''}
        </Text>
        {!!reason && (
          <Text variant="body14" muted>
            {reason}
          </Text>
        )}
      </View>
      <TripRoute origin={t.origin_text ?? '—'} destination={t.destination_text ?? '—'} lines={3} />
      {driver && (
        <Group>
          <View style={styles.block}>
            <Field label="Conductor" value={driver.name} big />
            <Field label="Auto" value={[driver.brand, driver.model, driver.color].filter(Boolean).join(' ') || '—'} />
            <View style={styles.pair}>
              <Field label="Placa" value={driver.plate} />
              <Field label="N.º de conductor" value={driver.unionNumber} />
            </View>
            {stars !== null && (
              <View accessible accessibilityLabel={`Tu calificación: ${stars} de 5 estrellas`} style={styles.stars}>
                <Text variant="body14" muted>
                  Tu calificación
                </Text>
                <RatingStars value={stars} />
              </View>
            )}
          </View>
        </Group>
      )}
    </CommonScreen>
  );
}

const styles = StyleSheet.create({
  top: { gap: theme.spacing['2xs'], paddingTop: theme.spacing.xs },
  block: { gap: theme.spacing.sm, padding: theme.spacing.md },
  pair: { flexDirection: 'row', gap: theme.spacing['2xl'] },
  stars: { gap: theme.spacing['2xs'] },
});
