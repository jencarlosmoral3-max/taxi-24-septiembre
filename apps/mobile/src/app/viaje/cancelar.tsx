import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Chip, Text } from '@/components';
import { rideErrorMessage } from '@/lib/rideCore';
import { useRideGuard } from '@/lib/rideUi';
import { cancelRide } from '@/lib/rides';
import { useActiveRide, useRefreshRide } from '@/lib/useRide';
import { theme } from '@/theme/theme';

// El servidor guarda el motivo como texto libre (cancel_reason, <= 500): los motivos dependen de si ya hay conductor asignado.
const SEARCH_REASONS = ['Nadie aceptó / tarda mucho', 'Cambié de planes', 'Pedí por error', 'Otro'];
const DRIVER_REASONS = ['El conductor tarda mucho', 'Cambié de planes', 'Pedí por error', 'El conductor pidió cancelar', 'Otro'];

export default function Cancelar() {
  const insets = useSafeAreaInsets();
  const { ride } = useActiveRide();
  const reasons = ride?.status === 'requested' ? SEARCH_REASONS : DRIVER_REASONS;
  const refreshRide = useRefreshRide();
  const ok = useRideGuard(['requested', 'assigned', 'driver_arrived']);
  const [reason, setReason] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: (r: string) => cancelRide(ride!.id, r),
    onError: (e) => Alert.alert('No se pudo cancelar', rideErrorMessage(e)),
    onSettled: () => refreshRide(), // la guarda de ruta lleva a inicio al quedar sin viaje (o a la pantalla del nuevo estado)
  });

  if (!ok) return null;
  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing.xl, paddingBottom: insets.bottom + theme.spacing.md }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text variant="title24" accessibilityRole="header">
          ¿Por qué cancelas?
        </Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {reasons.map((r) => (
            <Chip key={r} label={r} selected={r === reason} role="radio" onPress={() => setReason(r)} />
          ))}
        </View>
      </ScrollView>
      <View style={styles.actions}>
        {!reason && (
          <Text variant="body14" muted style={styles.hint}>
            Elige un motivo
          </Text>
        )}
        <Button label="Cancelar viaje" variant="danger" loading={cancel.isPending} disabled={!reason || !ride} onPress={() => reason && cancel.mutate(reason)} />
        <Button label="Volver" variant="secondary" onPress={() => router.back()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding },
  scroll: { gap: theme.spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  hint: { textAlign: 'center' },
  actions: { gap: theme.spacing.sm },
});
