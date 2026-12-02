import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/Text';
import { theme } from '@/theme/theme';

// Reemplazo de MapScreen cuando el viaje no trae coordenadas: solo los textos de origen y destino, y los botones de la fase.
export function NoMapPanel({ origin, destination, children }: { origin: string; destination?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top + theme.spacing.xl, paddingBottom: insets.bottom + theme.spacing.md }]}>
      <ScrollView style={styles.info} contentContainerStyle={styles.infoContent}>
        <Text muted>No pudimos ubicar este viaje en el mapa.</Text>
        <Text variant="body14Medium" muted>
          Recogida
        </Text>
        <Text variant="title18">{origin}</Text>
        {!!destination && (
          <>
            <Text variant="body14Medium" muted>
              Destino
            </Text>
            <Text variant="title18">{destination}</Text>
          </>
        )}
      </ScrollView>
      <View style={styles.actions}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding },
  info: { flex: 1 },
  infoContent: { gap: theme.spacing.xs, paddingBottom: theme.spacing.md },
  actions: { gap: theme.spacing.sm },
});
