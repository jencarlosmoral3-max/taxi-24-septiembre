import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Rise, Text } from '@/components';
import { Group } from '@/components/CommonScreen';
import { PHOTO_LABELS } from '@/components/driver/PhotoSlot';
import { driverTag, photoStep, type PhotoKey } from '@/lib/driverCore';
import { openUrl } from '@/lib/driverFlow';
import { useApplicationState } from '@/lib/useDriver';
import { useSlow } from '@/lib/useSlow';
import { rideErrorMessage } from '@/lib/rideCore';
import { unionWhatsAppUrl } from '@/lib/unionContact';
import { theme } from '@/theme/theme';

const NEXT = [
  'El sindicato revisa tus documentos y tu vehículo.',
  'Abre Vyro para ver si ya te aprobaron.',
  'Entras a Vyro y te pones en línea para recibir pedidos.',
];

export default function Pendiente() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const q = useApplicationState();
  const app = q.data ?? null;
  const slow = useSlow(q.isPending);
  const leave = q.state === 'approved' || q.state === 'none';
  // dismissTo vuelve al inicio que ya esta en la pila (un Redirect apilaria un segundo inicio).
  useEffect(() => {
    if (leave) router.dismissTo('/conductor');
  }, [leave, router]);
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
  const wa = unionWhatsAppUrl('Hola, consulto por mi solicitud de conductor en Vyro.');
  const alertState = rejected || suspended;
  const tone = alertState ? theme.colors.danger : theme.colors.primary;
  return (
    <View style={styles.root}>
      <ScrollView style={styles.flex} contentContainerStyle={[styles.content, pad, { paddingBottom: theme.spacing.md }]}>
        <Rise>
          <View style={[styles.icon, { borderColor: tone }]}>
            <MaterialCommunityIcons name={alertState ? 'alert-circle-outline' : 'clock-outline'} size={theme.size.toggleHeight / 2} color={tone} />
          </View>
        </Rise>
        <Text variant="title24" accessibilityRole="header">
          {suspended ? 'Cuenta suspendida' : rejected ? 'Solicitud rechazada' : 'Solicitud en revisión'}
        </Text>
        {!!app && <Text variant="body16Medium">{driverTag(app)}</Text>}
        {suspended ? (
          <Text muted>Tu cuenta de conductor está suspendida. Escribe al sindicato para saber el motivo.</Text>
        ) : rejected ? (
          <>
            <Text muted>El sindicato no pudo aprobar tu solicitud:</Text>
            <Text variant="body16Medium">{app?.rejectedReason || 'Sin motivo indicado. Escribe al sindicato.'}</Text>
            {rejectedDocs.length > 0 && (
              <>
                <Text variant="title18" accessibilityRole="header">
                  Documentos a corregir
                </Text>
                <Group>
                  {rejectedDocs.map(([k, d]) => (
                    <View key={k} style={styles.doc}>
                      <Text variant="body16Medium">{PHOTO_LABELS[k]}</Text>
                      {!!d.reason && (
                        <Text variant="body14" color={theme.colors.danger}>
                          {d.reason}
                        </Text>
                      )}
                    </View>
                  ))}
                </Group>
              </>
            )}
          </>
        ) : (
          <>
            <Text muted>Recibimos tus datos. El sindicato los está revisando; suele tardar poco.</Text>
            <Text variant="title18" accessibilityRole="header">
              Qué pasa ahora
            </Text>
            {NEXT.map((t, i) => (
              <Rise key={t} index={i + 1} style={styles.step}>
                <View style={styles.num}>
                  <Text variant="body14Medium" color={theme.colors.onPrimary}>
                    {i + 1}
                  </Text>
                </View>
                <Text style={styles.flex}>{t}</Text>
              </Rise>
            ))}
          </>
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        {rejected && <Button label="Corregir solicitud" onPress={() => router.replace(firstStep ? `/conductor/registro?paso=${firstStep}` : '/conductor/registro')} />}
        {!!wa && <Button label="Escribir al sindicato por WhatsApp" variant={rejected ? 'secondary' : 'primary'} onPress={() => openUrl(wa)} />}
        <Button label="Volver al inicio" variant="text" onPress={() => router.back()} />
      </View>
    </View>
  );
}

const NUM = theme.size.icon + 4;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: theme.size.screenPadding, gap: theme.spacing.md },
  icon: {
    width: theme.size.toggleHeight,
    height: theme.size.toggleHeight,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doc: { gap: theme.spacing['2xs'], padding: theme.spacing.md },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
  num: { width: NUM, height: NUM, borderRadius: theme.radii.pill, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  footer: { gap: theme.spacing.xs, paddingHorizontal: theme.size.screenPadding, paddingTop: theme.spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
});
