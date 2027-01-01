import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { RoundButton } from '@/components/RoundButton';
import { theme } from '@/theme/theme';

type Props = {
  onSos: () => void;
  onCenter?: () => void; // solo cuando el conductor movio el mapa
  onNavigate?: () => void;
  onCall?: () => void;
  callDisabled?: boolean;
};

// Controles sobre el borde de la hoja del conductor: SOS a la izquierda (con texto: en una emergencia no se adivina un icono) y navegar / llamar a la derecha.
export function MapTools({ onSos, onCenter, onNavigate, onCall, callDisabled }: Props) {
  return (
    <View pointerEvents="box-none" style={styles.row}>
      <Button label="SOS" variant="danger" accessibilityLabel="SOS, enviar alerta de emergencia" onPress={onSos} style={styles.sos} />
      <View pointerEvents="box-none" style={styles.round}>
        {onCenter && <RoundButton icon="crosshairs-gps" label="Centrar el mapa" onPress={onCenter} />}
        {onCall && <RoundButton icon="phone-outline" label="Llamar al pasajero" onPress={onCall} disabled={callDisabled} />}
        {onNavigate && <RoundButton icon="navigation-variant-outline" label="Navegar" onPress={onNavigate} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sos: { minHeight: theme.size.touchMin, paddingHorizontal: theme.spacing.lg },
  round: { flexDirection: 'row', gap: theme.spacing.xs },
});
