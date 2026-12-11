import { usePathname } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { DEMO_BANNER_H, esDemo, onDemoChange } from '@/lib/demo';
import { enableLocationServices, useDriverLocal } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

// Avisos persistentes: sin posiciones del GPS por más de 60 s (apagado o sin señal) y 3 latidos seguidos que no llegaron al servidor (sin red).
// En todos el pasajero deja de ver al conductor.
function Content() {
  const failing = useDriverLocal((s) => s.gpsFailing);
  const lost = useDriverLocal((s) => s.gpsLost);
  if (!failing && !lost) return null;
  const text = lost === 'off' ? 'GPS apagado: el pasajero no te ve.' : lost === 'nosignal' ? 'Sin señal de GPS: el pasajero no te ve. Sal a un lugar abierto.' : 'No pudimos actualizar tu ubicación. Revisa tu conexión.';
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Text variant="body14Medium">{text}</Text>
      {lost === 'off' && <Button label="Activar" accessibilityLabel="Activar la ubicación del teléfono" onPress={() => void enableLocationServices()} />}
    </View>
  );
}

// Flotante para las demás pantallas del modo conductor. En el home va dentro del panel (LocationBannerInline) para no tapar el botón Perfil.
export function LocationBanner() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const demo = useSyncExternalStore(onDemoChange, esDemo); // en demo el aviso queda debajo de la franja
  if (pathname === '/conductor') return null;
  return (
    <View style={[styles.floating, { top: insets.top + theme.spacing.sm + (demo ? DEMO_BANNER_H : 0) }]} pointerEvents="box-none">
      <Content />
    </View>
  );
}

export const LocationBannerInline = Content;

const styles = StyleSheet.create({
  floating: { position: 'absolute', left: theme.spacing.md, right: theme.spacing.md, zIndex: 10 },
  box: { gap: theme.spacing.sm, padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.danger },
});
