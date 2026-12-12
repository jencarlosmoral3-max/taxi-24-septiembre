// Mensajes rápidos antes del viaje: botones con códigos cerrados (sin texto libre ni teléfonos) y el último mensaje recibido.
import { StyleSheet, View } from 'react-native';

import { codesFor, statusLine, textOf, type MsgRole } from '@/lib/messagesCore';
import { useRideMessages } from '@/lib/useRideMessages';
import { theme } from '@/theme/theme';

import { Chip } from './Chip';
import { Text } from './Text';

const FROM: Record<MsgRole, string> = { passenger: 'Conductor', driver: 'Pasajero' }; // quién habla a quien ve la pantalla

export function QuickMessages({ role, rideId }: { role: MsgRole; rideId: string }) {
  const { incoming, out, send, retry, dismiss, cooling } = useRideMessages(rideId);
  const line = statusLine(out);
  const last = out[out.length - 1];
  const text = incoming ? textOf(incoming.code) : null;
  return (
    <View style={styles.box}>
      {text && (
        <View style={styles.incoming} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${FROM[role]} dice: ${text}`}>
          <Text variant="body14" muted>
            {FROM[role]} dice
          </Text>
          <Text variant="body16Medium">{text}</Text>
        </View>
      )}
      <View style={styles.row}>
        {codesFor(role).map((code) => (
          <Chip key={code} label={textOf(code)!} accessibilityLabel={`Enviar mensaje: ${textOf(code)}`} disabled={cooling} onPress={() => send(code)} />
        ))}
      </View>
      {line && (
        <View style={styles.row}>
          <Text variant="body14" muted={line.kind === 'info'} accessibilityLiveRegion="polite" accessibilityRole={line.kind === 'error' ? 'alert' : undefined} style={styles.status}>
            {line.text}
          </Text>
          {last?.status === 'failed' && <Chip label={last.canRetry ? 'Reintentar' : 'Cerrar'} onPress={() => (last.canRetry ? retry(last.id) : dismiss(last.id))} />}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: theme.spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.sm },
  incoming: { padding: theme.spacing.md, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border },
  status: { flexShrink: 1 },
});
