import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import type { PhotoKey } from '@/lib/driverCore';
import { theme } from '@/theme/theme';

export const PHOTO_LABELS: Record<PhotoKey, string> = {
  license: 'Licencia de conducir',
  ciFront: 'Carnet de identidad (anverso)',
  ciBack: 'Carnet de identidad (reverso)',
  car: 'Foto del vehículo',
  selfie: 'Selfie',
  ruat: 'RUAT (registro del vehículo)',
  soat: 'SOAT',
  roseta: 'Roseta de inspección técnica vehicular',
};
// Paso del registro donde se toma cada foto.
export const photoStep = (k: PhotoKey) => (k === 'car' || k === 'selfie' ? 3 : 1);

// Tocar abre camara / galeria (lo decide el padre en onPress). `note` reemplaza el texto de estado (p. ej. motivo de rechazo).
export function PhotoSlot({ label, ready, onPress, note, disabled }: { label: string; ready: boolean; onPress: () => void; note?: string; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: ready, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.slot, ready && styles.ready, pressed && styles.pressed]}
    >
      <MaterialCommunityIcons
        name={ready ? 'check-circle' : 'camera-outline'}
        size={theme.size.icon * 1.4}
        color={ready ? theme.colors.success : theme.colors.textMuted}
      />
      <View style={styles.flex}>
        <Text variant="body16Medium">{label}</Text>
        <Text variant="body14" color={note ? theme.colors.danger : ready ? theme.colors.success : theme.colors.textMuted}>
          {note ?? (ready ? 'Foto lista · toca para cambiarla' : 'Toca para tomar o elegir una foto')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.size.ctaHeight + theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radii.input,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
  },
  ready: { borderStyle: 'solid', borderColor: theme.colors.success },
  pressed: { opacity: 0.8 },
  flex: { flex: 1 },
});
