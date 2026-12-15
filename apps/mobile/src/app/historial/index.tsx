import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Button, Rise, Text } from '@/components';
import { CommonScreen, Group } from '@/components/CommonScreen';
import { formatDateTime, tripDate, tripStatus } from '@/lib/commonExtras';
import { formatMoney } from '@/lib/money';
import { rideErrorMessage } from '@/lib/rideCore';
import { useSlow } from '@/lib/useSlow';
import { useTrips } from '@/lib/useTrips';
import { useAppMode } from '@/store/appMode';
import { theme } from '@/theme/theme';

export default function Historial() {
  const router = useRouter();
  const trips = useTrips();
  const list = trips.data ?? [];
  const driver = useAppMode((s) => s.mode) === 'driver';
  const slow = useSlow(trips.isPending);
  return (
    <CommonScreen title={driver ? 'Tus viajes como conductor' : 'Historial de viajes'}>
      {trips.isPending && <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Cargando viajes" />}
      {trips.isPending && slow && (
        <>
          <Text muted>Esto tarda más de lo normal. Revisa tu conexión.</Text>
          <Button label="Reintentar" variant="secondary" onPress={() => trips.refetch()} />
        </>
      )}
      {trips.isError && (
        <>
          <Text accessibilityRole="alert">{rideErrorMessage(trips.error)}</Text>
          <Button label="Reintentar" variant="secondary" onPress={() => trips.refetch()} />
        </>
      )}
      {trips.isSuccess && list.length === 0 && (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="map-marker-path" size={theme.size.icon * 2} color={theme.colors.textMuted} />
          <Text muted style={styles.center}>
            {driver ? 'Aún no tienes viajes como conductor. Cuando completes el primero, aparecerá aquí.' : 'Aún no tienes viajes. Cuando hagas el primero, aparecerá aquí.'}
          </Text>
        </View>
      )}
      {list.length > 0 && (
        <Group>
          {list.map((t, i) => {
            const st = tripStatus(t.status, t.cancel_reason);
            const date = formatDateTime(tripDate(t), false);
            return (
              <Rise key={t.id} index={i}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${date}, de ${t.origin_text ?? '—'} a ${t.destination_text ?? '—'}, ${t.final_fare_cents === null ? '' : formatMoney(t.final_fare_cents) + ', '}${st.label}`}
                  onPress={() => router.push({ pathname: '/historial/[id]', params: { id: t.id } })}
                  style={({ pressed }) => [styles.trip, pressed && styles.pressed]}
                >
                  <View style={styles.main}>
                    <Text variant="body16Medium" numberOfLines={2}>
                      {t.origin_text ?? '—'} → {t.destination_text ?? '—'}
                    </Text>
                    <Text variant="body14" muted>
                      {date} · <Text variant="body14Medium" color={st.ok ? theme.colors.success : theme.colors.danger}>{st.label}</Text>
                    </Text>
                  </View>
                  {t.final_fare_cents !== null && <Text variant="amount20">{formatMoney(t.final_fare_cents)}</Text>}
                </Pressable>
              </Rise>
            );
          })}
        </Group>
      )}
    </CommonScreen>
  );
}

const styles = StyleSheet.create({
  trip: { minHeight: theme.size.ctaHeight + theme.spacing.md, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, padding: theme.spacing.md },
  main: { flex: 1, gap: theme.spacing['2xs'] },
  pressed: { backgroundColor: theme.colors.surface2 },
  empty: { alignItems: 'center', gap: theme.spacing.md, paddingVertical: theme.spacing['4xl'] },
  center: { textAlign: 'center' },
});
