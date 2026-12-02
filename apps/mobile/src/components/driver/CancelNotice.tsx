import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components';
import { useDriverLocal } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

const AUTO_CLOSE_MS = 10_000;

// Aviso en el home cuando el pasajero canceló un viaje en curso. Se cierra con "Entendido" o solo a los 10 s.
export function CancelNotice() {
  const show = useDriverLocal((s) => s.cancelNotice);
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => useDriverLocal.getState().setCancelNotice(false), AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [show]);
  if (!show) return null;
  return (
    <View style={styles.root} accessibilityLiveRegion="polite">
      <Text variant="body16Medium">El pasajero canceló el viaje. Sigues en línea.</Text>
      <Button label="Entendido" variant="secondary" onPress={() => useDriverLocal.getState().setCancelNotice(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: theme.spacing.sm, padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border },
});
