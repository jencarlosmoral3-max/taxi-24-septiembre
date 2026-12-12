import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { useQrImage } from '@/lib/qr';
import { isDemoQr } from '@/lib/qrCore';
import { rideErrorMessage } from '@/lib/rideCore';
import { theme } from '@/theme/theme';

// Un QR solo se lee con fondo blanco puro y margen alrededor: no usa colores del tema a propósito.
const PAPER = '#FFFFFF';
const INK = '#000000';

// Imagen del QR vigente sobre papel blanco. `size` es el lado de la imagen; el margen (16 dp) va aparte.
export function QrView({ path, size }: { path: string; size: number }) {
  const q = useQrImage(path);
  const side = size + 2 * PAD;
  if (isDemoQr(path)) return <DemoQr size={size} />;
  if (q.isError) {
    return (
      <View style={styles.msg} accessibilityRole="alert">
        <Text color={theme.colors.danger}>{rideErrorMessage(q.error)}</Text>
        <Button label="Reintentar" variant="secondary" onPress={() => void q.refetch()} />
      </View>
    );
  }
  return (
    <View style={[styles.paper, { width: side, height: side }]}>
      {q.data ? (
        <Image source={{ uri: q.data }} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel="Código QR de cobro del conductor" />
      ) : (
        <ActivityIndicator color={INK} accessibilityLabel="Cargando el QR" />
      )}
    </View>
  );
}

const PAD = 16;
const CELLS = 9;

// QR de ejemplo del modo demo: un tablero sin los cuadros de posición de un QR real (ninguna cámara lo lee) y con la palabra DEMO encima.
function DemoQr({ size }: { size: number }) {
  const cell = size / CELLS;
  const on = (r: number, c: number) => (r * 7 + c * 5 + r * c) % 3 === 0;
  return (
    <View style={[styles.paper, { width: size + 2 * PAD, height: size + 2 * PAD }]} accessible accessibilityLabel="QR de ejemplo del modo demo. No sirve para pagar.">
      <View style={{ width: size, height: size }}>
        {Array.from({ length: CELLS }, (_, r) => (
          <View key={r} style={styles.row}>
            {Array.from({ length: CELLS }, (_, c) => (
              <View key={c} style={{ width: cell, height: cell, backgroundColor: on(r, c) ? INK : PAPER }} />
            ))}
          </View>
        ))}
      </View>
      <View style={styles.demoTag}>
        <Text variant="title20" color={INK}>
          DEMO
        </Text>
        <Text variant="body14" color={INK}>
          No sirve para pagar
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  paper: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: PAPER, borderRadius: theme.radii.input },
  msg: { gap: theme.spacing.sm, padding: theme.spacing.md },
  row: { flexDirection: 'row' },
  demoTag: { position: 'absolute', alignItems: 'center', backgroundColor: PAPER, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs, borderRadius: theme.radii.input, borderWidth: 2, borderColor: INK },
});
