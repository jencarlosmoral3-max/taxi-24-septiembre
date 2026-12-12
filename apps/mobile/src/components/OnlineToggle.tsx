import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { theme } from '@/theme/theme';

import { Text } from './Text';
import { usePressScale } from './usePressScale';

type Props = { online: boolean; onToggle: (next: boolean) => void; disabled?: boolean };

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Interruptor "En línea": barra verde con la perilla a la derecha; fuera de línea es gris con la perilla de encendido.
export function OnlineToggle({ online, onToggle, disabled }: Props) {
  const press = usePressScale();
  const label = online ? 'En línea' : 'Fuera de línea';
  return (
    <AnimatedPressable
      accessibilityRole="switch"
      accessibilityLabel="Disponible para viajes"
      accessibilityValue={{ text: label }}
      accessibilityState={{ checked: online, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onToggle(!online)}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={[styles.base, online ? styles.on : styles.off, press.style, disabled && styles.disabled]}
    >
      <Text variant="title20" maxFontSizeMultiplier={1.3}>{label}</Text>
      <View style={styles.knob}>
        <MaterialCommunityIcons
          name={online ? 'check' : 'power'}
          size={theme.size.icon + 4}
          color={online ? theme.colors.successStrong : theme.colors.onPrimary}
        />
      </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: theme.size.switchHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
    borderRadius: theme.radii.pill,
    paddingLeft: theme.spacing.xl,
    paddingRight: theme.spacing.xs,
  },
  on: { backgroundColor: theme.colors.successStrong },
  off: { backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border },
  knob: {
    width: theme.size.switchKnob,
    height: theme.size.switchKnob,
    borderRadius: theme.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.text,
  },
  disabled: { opacity: 0.4 },
});
