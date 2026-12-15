import { ActivityIndicator, Animated, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { theme } from '@/theme/theme';

import { Text } from './Text';
import { usePressScale } from './usePressScale';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'success' | 'pill' | 'text';

type Props = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  labelColor?: string; // p. ej. rojo en "Cancelar" como texto
  style?: StyleProp<ViewStyle>;
};

const { colors } = theme;
const bg: Record<ButtonVariant, string> = {
  primary: colors.primary,
  secondary: colors.surface2,
  danger: colors.dangerStrong,
  success: colors.successStrong,
  pill: colors.surface2,
  text: 'transparent',
};
const fg: Record<ButtonVariant, string> = {
  primary: colors.onPrimary,
  secondary: colors.text,
  danger: colors.text,
  success: colors.text,
  pill: colors.text,
  text: colors.text,
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Button({ label, onPress, variant = 'primary', loading, disabled, accessibilityLabel, labelColor, style }: Props) {
  const inactive = disabled || loading;
  const off = disabled && !loading && variant !== 'text';
  const press = usePressScale();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      // Android rearma la descripción solo si hay etiqueta: sin ella, "ocupado" quedaba pegado al volver de loading.
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={[
        styles.base,
        variant === 'pill' || variant === 'text' ? styles[variant] : styles.full,
        { backgroundColor: off ? colors.surface2 : bg[variant] },
        (variant === 'secondary' || off) && styles.bordered,
        press.style,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg[variant]} />
      ) : (
        <Text variant="body16Medium" color={off ? colors.textMuted : (labelColor ?? fg[variant])} maxFontSizeMultiplier={1.3} style={styles.label}>
          {label}
        </Text>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', borderRadius: theme.radii.pill },
  full: { minHeight: theme.size.ctaHeight, paddingHorizontal: theme.spacing.xl },
  pill: { minHeight: theme.size.touchMin, paddingHorizontal: theme.spacing.lg, alignSelf: 'flex-start' },
  text: { minHeight: theme.size.touchMin, paddingHorizontal: theme.spacing.md, alignSelf: 'center' },
  bordered: { borderWidth: 1, borderColor: colors.border },
  label: { textAlign: 'center' },
});
