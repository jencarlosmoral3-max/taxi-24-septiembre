import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { theme } from '@/theme/theme';

import { Text } from './Text';

// Origen y destino unidos por un riel, igual que en la tarifa del pasajero.
export function TripRoute({ origin, destination, lines = 2 }: { origin: string; destination: string; lines?: number }) {
  return (
    <View style={styles.trip} accessible accessibilityLabel={`Origen: ${origin}. Destino: ${destination}`}>
      <View style={styles.rail} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={styles.dot} />
        <View style={styles.line} />
        <MaterialCommunityIcons name="map-marker" size={theme.size.icon - 6} color={theme.colors.text} />
      </View>
      <View style={styles.places}>
        <Text variant="body16Medium" numberOfLines={lines}>
          {origin}
        </Text>
        <Text variant="body16Medium" numberOfLines={lines}>
          {destination}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  trip: { flexDirection: 'row', alignItems: 'stretch', gap: theme.spacing.sm },
  rail: { alignItems: 'center', paddingVertical: theme.spacing['2xs'] + 2 },
  dot: { width: 10, height: 10, borderRadius: theme.radii.pill, backgroundColor: theme.colors.primary },
  line: { flex: 1, width: 2, minHeight: theme.spacing.sm, marginVertical: theme.spacing['2xs'] - 1, backgroundColor: theme.colors.border },
  places: { flex: 1, gap: theme.spacing.xs },
});
