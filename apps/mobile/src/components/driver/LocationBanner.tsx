import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { enableLocationServices, useDriverLocal } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

// Dos avisos persistentes: sin posiciones del GPS por más de 60 s (apagado o sin señal) y 3 latidos seguidos que no llegaron al servidor (sin red).
// En ambos el pasajero deja de ver al conductor.
export function LocationBanner() {
  const failing = useDriverLocal((s) => s.gpsFailing);
  const lost = useDriverLocal((s) => s.gpsLost);
  const insets = useSafeAreaInsets();
  if (!failing && !lost) return null;
  return (
    <View style={[styles.root, { top: insets.top + theme.spacing.sm }]} accessibilityLiveRegion="polite" pointerEvents="box-none">
      <Text variant="body14Medium">{lost ? 'GPS apagado o sin señal: el pasajero no te ve.' : 'No pudimos actualizar tu ubicación. Revisa tu conexión.'}</Text>
      {lost && <Button label="Activar" accessibilityLabel="Activar la ubicación del teléfono" onPress={() => void enableLocationServices()} />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: theme.spacing.md, right: theme.spacing.md, zIndex: 10, gap: theme.spacing.sm, padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.danger },
});
