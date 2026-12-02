import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { PHOTO_LABELS, photoStep } from '@/components/driver/PhotoSlot';
import { driverTag, type PhotoKey } from '@/lib/driverCore';
import { openUrl, UNION_WHATSAPP } from '@/lib/driverFlow';
import { useApplicationState } from '@/lib/useDriver';
import { rideErrorMessage } from '@/lib/rideCore';
import { theme } from '@/theme/theme';

const NEXT = [
  'El sindicato revisa tus documentos y tu vehículo.',
  'Abre Vyro para ver si ya te aprobaron.',
  'Entras a Vyro y te pones en línea para recibir pedidos.',
];

// Tras 12 s de carga se ofrece reintentar (red lenta o colgada).
function useSlow(active: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setSlow(true), 12_000);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [active]);
  return slow;
}

export default function Pendiente() {
  const insets = useSafeAreaInsets();
  const q = useApplicationState();
  const app = q.data ?? null;
  const slow = useSlow(q.isPending);
  const leave = q.state === 'approved' || q.state === 'none';
  // dismissTo vuelve al inicio que ya esta en la pila (un Redirect apilaria un segundo inicio).
  useEffect(() => {
    if (leave) router.dismissTo('/conductor');
  }, [leave]);
  const pad = { paddingTop: insets.top + theme.spacing['3xl'], paddingBottom: insets.bottom + theme.spacing.md };
  if (q.isPending) {
    return (
      <View style={[styles.root, styles.content, pad]}>
        <ActivityIndicator color={theme.colors.primary} />
        {slow && (
          <>
            <Text muted>Esto tarda más de lo normal. Revisa tu conexión.</Text>
            <Button label="Reintentar" onPress={() => q.refetch()} />
          </>
        )}
      </View>
    );
  }
  if (q.isError) {
    return (
      <View style={[styles.root, styles.content, pad]}>
        <Text variant="title20">No pudimos cargar tu solicitud</Text>
        <Text muted>{rideErrorMessage(q.error)}</Text>
        <Button label="Reintentar" onPress={() => q.refetch()} loading={q.isFetching} />
        <Button label="Volver al inicio" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }
  if (leave) return null; // aprobada (o sin solicitud): el inicio decide
  const rejected = q.state === 'rejected';
  const rejectedDocs = (Object.entries(app?.documents ?? {}) as [PhotoKey, { status: string; reason: string | null }][]).filter(([, d]) => d.status === 'rejected');
  const firstStep = rejectedDocs.length ? Math.min(...rejectedDocs.map(([k]) => photoStep(k))) : undefined;
  const suspended = q.state === 'suspended';
  const wa = UNION_WHATSAPP && `https://wa.me/${UNION_WHATSAPP}?text=${encodeURIComponent('Hola, consulto por mi solicitud de conductor en Vyro.')}`;
  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, pad]}>
      <View style={styles.icon}>
        <MaterialCommunityIcons name={rejected || suspended ? 'alert-circle-outline' : 'clock-outline'} size={theme.size.toggleHeight / 2} color={rejected || suspended ? theme.colors.danger : theme.colors.primary} />
      </View>
      <Text variant="title24" accessibilityRole="header">
        {suspended ? 'Cuenta suspendida' : rejected ? 'Solicitud rechazada' : 'Solicitud en revisión'}
      </Text>
      {!!app && <Text variant="body16Medium">{driverTag(app)}</Text>}
      {suspended ? (
        <Text muted>Tu cuenta de conductor está suspendida. Escribe al sindicato para saber el motivo.</Text>
      ) : rejected ? (
        <>
          <Text muted>El sindicato no pudo aprobar tu solicitud:</Text>
          <View style={styles.card}>
            <Text>{app?.rejectedReason || 'Sin motivo indicado. Escribe al sindicato.'}</Text>
          </View>
          {rejectedDocs.length > 0 && (
            <View style={styles.card}>
              <Text variant="title18">Documentos a corregir</Text>
              {rejectedDocs.map(([k, d]) => (
                <Text key={k}>
                  <Text variant="body16Medium">{PHOTO_LABELS[k]}</Text>
                  {d.reason ? `: ${d.reason}` : ''}
                </Text>
              ))}
            </View>
          )}
          <Button label="Corregir solicitud" onPress={() => router.replace(firstStep ? `/conductor/registro?paso=${firstStep}` : '/conductor/registro')} />
        </>
      ) : (
        <>
          <Text muted>Recibimos tus datos. El sindicato los está revisando; suele tardar poco.</Text>
          <View style={styles.card}>
            <Text variant="title18">Qué pasa ahora</Text>
            {NEXT.map((t, i) => (
              <View key={t} style={styles.step}>
                <Text variant="body16Medium" color={theme.colors.primary}>
                  {i + 1}
                </Text>
                <Text style={styles.flex}>{t}</Text>
              </View>
            ))}
          </View>
        </>
      )}
      {!!wa && <Button label="Escribir al sindicato por WhatsApp" variant={rejected ? 'secondary' : 'primary'} onPress={() => openUrl(wa)} />}
      <Button label="Volver al inicio" variant="secondary" onPress={() => router.back()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  content: { paddingHorizontal: theme.size.screenPadding, gap: theme.spacing.md },
  icon: {
    width: theme.size.toggleHeight,
    height: theme.size.toggleHeight,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface },
  step: { flexDirection: 'row', gap: theme.spacing.sm },
  flex: { flex: 1 },
});
