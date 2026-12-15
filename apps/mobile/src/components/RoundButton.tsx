import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Animated, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { theme } from '@/theme/theme';

import { usePressScale } from './usePressScale';

type Props = {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string; // sin texto visible: la etiqueta es lo que oye TalkBack
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Control redondo de 48 dp para ir sobre el mapa (perfil, centrar).
export function RoundButton({ icon, label, onPress, disabled, style }: Props) {
  const press = usePressScale();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={[styles.base, disabled && styles.off, press.style, style]}
    >
      <MaterialCommunityIcons name={icon} size={theme.size.icon + 2} color={theme.colors.text} />
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    width: theme.size.touchMin,
    height: theme.size.touchMin,
    borderRadius: theme.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  off: { opacity: 0.4 },
});
