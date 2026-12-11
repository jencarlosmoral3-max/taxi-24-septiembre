import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { uuidv4 } from '@/lib/rideCore';
import { triggerSos } from '@/lib/rides';
import { esDemo } from '@/lib/demo';
import { DEMO_SOS, sosPosition } from '@/lib/rideUi';
import { theme } from '@/theme/theme';

// Alerta SOS del conductor: `ask` pide confirmar y `status` es el bloque de resultado (null si aun no se pulso).
export function useSos(rideId: string) {
  const eventId = useRef<string | null>(null); // una por pulsacion de SOS; reintentar con el mismo id no duplica la alerta
  const sos = useMutation({
    mutationFn: async () => {
      eventId.current ??= uuidv4();
      return triggerSos({ clientEventId: eventId.current, rideId, position: await sosPosition() });
    },
  });
  const ask = () =>
    Alert.alert('¿Enviar alerta de emergencia?', 'Avisaremos al sindicato.', [
      { text: 'Volver', style: 'cancel' },
      { text: 'Enviar alerta', style: 'destructive', onPress: () => { eventId.current = null; sos.reset(); sos.mutate(); } },
    ]);
  const status =
    sos.isPending || sos.isSuccess || sos.isError ? (
      <View style={styles.box} accessibilityLiveRegion="polite">
        <Text variant="body16Medium">{sos.isPending ? 'Enviando alerta…' : sos.isSuccess ? (esDemo() ? 'Alerta simulada' : 'Alerta enviada') : 'No se pudo enviar la alerta'}</Text>
        <Text variant="body14" muted>
          {sos.isSuccess ? (esDemo() ? DEMO_SOS : 'El sindicato fue avisado.') : sos.isError ? sos.error.message : 'Un momento.'}
        </Text>
        {sos.isError && <Button label="Reintentar alerta" variant="danger" onPress={() => sos.mutate()} />}
      </View>
    ) : null;
  return { ask, status };
}

const styles = StyleSheet.create({
  box: { padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.danger },
});
