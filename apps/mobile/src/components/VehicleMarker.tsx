import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Marker, type LngLat } from '@maplibre/maplibre-react-native';
import { StyleSheet, View } from 'react-native';

import { VEHICLE_NOUN, type VehicleKind } from '@/lib/labels';
import { theme } from '@/theme/theme';

// Taxi o moto del viaje sobre el mapa.
export function VehicleMarker({ lngLat, kind }: { lngLat: LngLat; kind: VehicleKind }) {
  const noun = VEHICLE_NOUN[kind].tu;
  return (
    <Marker lngLat={lngLat}>
      <View style={styles.car} accessible accessibilityLabel={`${noun[0].toUpperCase()}${noun.slice(1)}`}>
        <MaterialCommunityIcons name={kind === 'moto' ? 'motorbike' : 'taxi'} size={theme.size.icon} color={theme.colors.onPrimary} />
      </View>
    </Marker>
  );
}

const styles = StyleSheet.create({
  car: {
    width: theme.size.touchMin * 0.75,
    height: theme.size.touchMin * 0.75,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary,
    borderWidth: 3,
    borderColor: theme.colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
