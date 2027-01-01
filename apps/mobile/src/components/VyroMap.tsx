import { Map, type StyleSpecification } from '@maplibre/maplibre-react-native';
import type { ComponentProps } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { theme } from '@/theme/theme';
import vyroDark from '../../assets/map/vyro-dark.json';

// Mapa base de Vyro: estilo empaquetado y controles comunes. El resto de props pasa a MapLibre.
// `hasBack`: la pantalla tiene "Volver" arriba a la izquierda y la atribución (obligatoria por licencia) va a su lado, no debajo.
export function VyroMap({ hasBack, ...props }: Omit<ComponentProps<typeof Map>, 'mapStyle'> & { hasBack?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <Map
      mapStyle={vyroDark as StyleSpecification}
      touchPitch={false}
      compass={false}
      logo={false}
      attributionPosition={{ top: insets.top + theme.spacing.xs, left: theme.spacing.xs + (hasBack ? theme.spacing.sm + theme.size.touchMin : 0) }}
      {...props}
    />
  );
}
