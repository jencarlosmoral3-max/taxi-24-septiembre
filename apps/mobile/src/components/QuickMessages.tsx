// Mensajes rápidos antes del viaje: botones con códigos cerrados (sin texto libre ni teléfonos) y el último mensaje recibido.
// Compacto: una línea de mensaje recibido y una sola fila de botones con scroll horizontal.
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

import { codesFor, incomingLine, statusLine, textOf, type MsgRole } from '@/lib/messagesCore';
import { useRideMessages } from '@/lib/useRideMessages';
import { theme } from '@/theme/theme';

import { Chip } from './Chip';
import { Text } from './Text';

const WHO: Record<MsgRole, string> = { passenger: 'Conductor', driver: 'Pasajero' }; // quién habla a quien ve la pantalla

export function QuickMessages({ role, rideId, trailing }: { role: MsgRole; rideId: string; trailing?: ReactNode }) {
  const { incoming, out, send, retry, dismiss, busy, cooling } = useRideMessages(rideId, role);
  const [now, setNow] = useState(Date.now);
  const has = !!incoming;
  useEffect(() => {
    if (!has) return;
    const t = setInterval(() => setNow(Date.now()), 15_000); // la antigüedad ("hace N min") se refresca sola
    return () => clearInterval(t);
  }, [has, incoming?.id]);

  const line = statusLine(out);
  const item = out[0];
  const text = incoming ? textOf(incoming.code) : null;
  return (
    <View style={styles.box}>
      {incoming && text && (
        // La etiqueta no lleva la antigüedad: el cambio de "hace N min" no debe re-anunciarse.
        <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${WHO[role]}: ${text}`}>
          <Text variant="body14Medium" numberOfLines={1}>
            {incomingLine(WHO[role], incoming, now)}
          </Text>
        </View>
      )}
      <View style={styles.row}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          {codesFor(role).map((code) => (
            <Chip key={code} label={textOf(code)!} accessibilityLabel={`Enviar mensaje: ${textOf(code)}`} disabled={busy} onPress={() => send(code)} />
          ))}
        </ScrollView>
        {trailing}
      </View>
      {line && (
        <View style={styles.status}>
          <Text variant="body14" muted={line.kind === 'info'} accessibilityLiveRegion="polite" accessibilityRole={line.kind === 'error' ? 'alert' : undefined} style={styles.flex}>
            {line.text}
          </Text>
          {item?.status === 'failed' && <Chip label={item.canRetry ? 'Reintentar' : 'Cerrar'} disabled={item.canRetry && cooling} onPress={item.canRetry ? retry : dismiss} />}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: theme.spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  chips: { gap: theme.spacing.xs },
  status: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  flex: { flex: 1 },
});
