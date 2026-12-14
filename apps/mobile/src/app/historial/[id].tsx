import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, RatingStars, Text } from '@/components';
import { CommonScreen, rowStyles } from '@/components/CommonScreen';
import { formatDateTime, paymentLabel, tripDate, tripStatus } from '@/lib/commonExtras';
import { formatMoney } from '@/lib/money';
import { closeText } from '@/lib/rideCore';
import { useTripDriver } from '@/lib/useRide';
import { useMyStars, useTrips } from '@/lib/useTrips';
import { useAppMode } from '@/store/appMode';
import { theme } from '@/theme/theme';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.field}>
      <Text variant="body14" muted>
        {label}
      </Text>
      <Text variant="body16Medium">{value}</Text>
    </View>
  );
}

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
      <CommonScreen title="Detalle del viaje">
        <Text muted>{trips.isPending ? 'Cargando…' : 'No encontramos este viaje. Puede que ya no esté disponible.'}</Text>
        <Button label="Ver mi historial" variant="secondary" onPress={() => router.replace('/historial')} />
      </CommonScreen>
    );
  }
  const st = tripStatus(t.status, t.cancel_reason);
  return (
    <CommonScreen title="Detalle del viaje">
      <View style={[rowStyles.row, styles.card]}>
        <Field label="Estado" value={st.label} />
        {closeText(t.status, t.cancel_reason) && <Field label="Motivo" value={closeText(t.status, t.cancel_reason)!} />}
        <Field label="Fecha y hora" value={formatDateTime(tripDate(t))} />
        <Field label="Origen" value={t.origin_text ?? '—'} />
        <Field label="Destino" value={t.destination_text ?? '—'} />
        {t.final_fare_cents !== null && <Field label="Monto" value={formatMoney(t.final_fare_cents)} />}
        {t.status === 'completed' && <Field label="Pago" value={paymentLabel(t.payment_method)} />}
      </View>
      {driver && (
        <View style={[rowStyles.row, styles.card]}>
          <Field label="Conductor" value={driver.name} />
          <Field label="Auto" value={[driver.brand, driver.model, driver.color].filter(Boolean).join(' ') || '—'} />
          <Field label="Placa" value={driver.plate} />
          <Field label="N.º de socio" value={driver.unionNumber} />
          {stars !== null && (
            <View accessible accessibilityLabel={`Tu calificación: ${stars} de 5 estrellas`} style={styles.field}>
              <Text variant="body14" muted>
                Tu calificación
              </Text>
              <RatingStars value={stars} />
            </View>
          )}
        </View>
      )}
      <Button label="Reportar un problema" variant="secondary" onPress={() => router.push('/soporte')} />
    </CommonScreen>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'column', alignItems: 'stretch', gap: theme.spacing.sm },
  field: { gap: theme.spacing['2xs'] },
});
