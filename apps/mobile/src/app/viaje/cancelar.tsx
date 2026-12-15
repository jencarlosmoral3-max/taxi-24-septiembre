import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { useSession } from '@/lib/auth';
import { conflictOutcome, rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { useRideGuard } from '@/lib/rideUi';
import { cancelRide } from '@/lib/rides';
import { rideKey, useActiveRide, useRefreshRide, type ActiveRide } from '@/lib/useRide';
import { theme } from '@/theme/theme';

// El servidor guarda el motivo como texto libre (cancel_reason, <= 500): los motivos dependen de si ya hay conductor asignado.
const SEARCH_REASONS = ['Nadie aceptó / tarda mucho', 'Cambié de planes', 'Pedí por error', 'Otro'];
const DRIVER_REASONS = ['El conductor tarda mucho', 'Cambié de planes', 'Pedí por error', 'El conductor pidió cancelar', 'Otro'];

export default function Cancelar() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { ride } = useActiveRide();
  const reasons = ride?.status === 'requested' ? SEARCH_REASONS : DRIVER_REASONS;
  const refreshRide = useRefreshRide();
  const ok = useRideGuard(['requested', 'assigned', 'driver_arrived']);
  const [reason, setReason] = useState<string | null>(null);
  const qc = useQueryClient();
  const uid = useSession()?.user.id;
  const cancel = useMutation({
    // El id va como variable: las opciones se reemplazan en cada render y `ride` puede ser ya el viaje nuevo.
    mutationFn: ({ id, reason: r }: { id: string; reason: string }) => cancelRide(id, r),
    onSuccess: (_, { id }) => {
      // Se conoce el resultado: el cache lo refleja ya y la guarda de ruta lleva a inicio sin esperar la red.
      qc.setQueryData<ActiveRide | null>(rideKey(uid), (r) => (r && r.id === id ? { ...r, status: 'cancelled_passenger' } : r));
      void refreshRide();
    },
    onError: (e, { id }) => {
      if (rideErrorCode(e) !== 'invalid_transition') return Alert.alert('No se pudo cancelar', rideErrorMessage(e));
      // Se relee: si el viaje ya esta cerrado la guarda mueve al usuario sin alarmar; si sigue en curso o la relectura falla, se avisa.
      void refreshRide().then(() => {
        const failed = qc.getQueryState(rideKey(uid))?.status === 'error';
        const cur = qc.getQueryData<ActiveRide | null>(rideKey(uid));
        if (conflictOutcome(cur, id, undefined, failed) === 'warn') Alert.alert('No se pudo cancelar', rideErrorMessage(e));
      });
    },
  });

  if (!ok) return null;
  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing.xl, paddingBottom: insets.bottom + theme.spacing.md }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text variant="title24" accessibilityRole="header">
          ¿Por qué cancelas?
        </Text>
        <View accessibilityRole="radiogroup">
          {reasons.map((r) => {
            const on = r === reason;
            return (
              <Pressable key={r} accessibilityRole="radio" accessibilityLabel={r} accessibilityState={{ checked: on }} onPress={() => setReason(r)} style={styles.reason}>
                <MaterialCommunityIcons name={on ? 'radiobox-marked' : 'radiobox-blank'} size={theme.size.icon + 4} color={on ? theme.colors.primary : theme.colors.textMuted} />
                <Text variant={on ? 'body16Medium' : 'body16'} style={styles.flex}>
                  {r}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={styles.actions}>
        {!reason && (
          <Text variant="body14" muted style={styles.hint}>
            Elige un motivo
          </Text>
        )}
        <Button label="Cancelar viaje" variant="danger" loading={cancel.isPending} disabled={!reason || !ride} onPress={() => reason && ride && cancel.mutate({ id: ride.id, reason })} />
        <Button label="Volver" variant="text" onPress={() => router.back()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding },
  scroll: { gap: theme.spacing.md },
  flex: { flex: 1 },
  reason: { minHeight: theme.size.ctaHeight, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
  hint: { textAlign: 'center' },
  actions: { gap: theme.spacing.sm },
});
