import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/Text';
import { useDriverLocal } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

// Aviso cuando 3 latidos seguidos no llegaron al servidor (sin red): el pasajero deja de ver al conductor.
export function LocationBanner() {
  const failing = useDriverLocal((s) => s.gpsFailing);
  const foregroundOnly = useDriverLocal((s) => s.online && !s.background);
  const insets = useSafeAreaInsets();
  if (!failing && !foregroundOnly) return null;
  return (
    <View style={[styles.root, { top: insets.top + theme.spacing.sm }]} accessibilityLiveRegion="polite" pointerEvents="none">
      <Text variant="body14Medium">{failing ? 'No pudimos actualizar tu ubicación. Revisa tu conexión.' : 'Sin permiso "todo el tiempo": el pasajero te ve solo con Vyro abierta.'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: theme.spacing.md, right: theme.spacing.md, zIndex: 10, padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.danger },
});
