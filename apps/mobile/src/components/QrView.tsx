import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { useQrImage } from '@/lib/qr';
import { rideErrorMessage } from '@/lib/rideCore';
import { theme } from '@/theme/theme';

// Un QR solo se lee con fondo blanco puro y margen alrededor: no usa colores del tema a propósito.
const PAPER = '#FFFFFF';
const INK = '#000000';

// Imagen del QR vigente sobre papel blanco. `size` es el lado de la imagen; el margen (16 dp) va aparte.
export function QrView({ path, size }: { path: string; size: number }) {
  const q = useQrImage(path);
  const side = size + 2 * PAD;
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

const styles = StyleSheet.create({
  paper: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: PAPER, borderRadius: theme.radii.input },
  msg: { gap: theme.spacing.sm, padding: theme.spacing.md },
});
