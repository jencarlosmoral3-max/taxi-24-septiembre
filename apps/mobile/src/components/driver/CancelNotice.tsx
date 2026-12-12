import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components';
import { useDriverLocal } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

const AUTO_CLOSE_MS = 10_000;

// Aviso en el home cuando un viaje en curso termina sin el conductor (lo canceló el pasajero o lo cerró el sindicato). Se cierra con "Entendido" o a los 10 s de la cancelación (aunque el home no estuviera montado).
export function CancelNotice() {
  const at = useDriverLocal((s) => s.cancelNoticeAt);
  const text = useDriverLocal((s) => s.cancelNoticeText);
  const online = useDriverLocal((s) => s.online);
  useEffect(() => {
    if (!at) return;
    const t = setTimeout(() => useDriverLocal.getState().setCancelNotice(null), Math.max(0, at + AUTO_CLOSE_MS - Date.now()));
    return () => clearTimeout(t);
  }, [at]);
  if (!at) return null;
  return (
    <View style={styles.root} accessibilityLiveRegion="polite">
      <Text variant="body16Medium">{online ? `${text} Sigues en línea.` : text}</Text>
      <Button label="Entendido" variant="secondary" onPress={() => useDriverLocal.getState().setCancelNotice(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: theme.spacing.sm, padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border },
});
