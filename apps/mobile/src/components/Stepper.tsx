import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Animated, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { parseMoneyCents } from '@/lib/money';
import { theme } from '@/theme/theme';

import { Text } from './Text';
import { usePressScale } from './usePressScale';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type StepProps = { icon: 'minus' | 'plus'; label: string; onPress: () => void; disabled?: boolean; bare?: boolean };

// − / +: 48 dp. `bare` = sin fondo (pasajeros); por defecto círculo gris (tarifa).
export function StepButton({ icon, label, onPress, disabled, bare }: StepProps) {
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
      style={[styles.step, !bare && styles.fill, disabled && styles.off, press.style]}
    >
      <MaterialCommunityIcons name={icon} size={bare ? theme.size.icon : theme.size.icon + 4} color={theme.colors.text} />
    </AnimatedPressable>
  );
}

type FareProps = {
  valueCents: number | null; // centavos; solo bolivianos enteros
  onChangeCents: (cents: number | null) => void;
  onBump: (bs: number) => void; // −1 / +1
  error?: string;
};

// Tarifa grande en el centro, − y + a los lados. El número también se puede escribir tocándolo.
export function FareStepper({ valueCents, onChangeCents, onBump, error }: FareProps) {
  const bs = valueCents === null ? '' : String(Math.floor(valueCents / 100));
  return (
    <View style={styles.row}>
      <StepButton icon="minus" label="Bajar 1 boliviano" disabled={valueCents !== null && valueCents <= 0} onPress={() => onBump(-1)} />
      <View style={styles.amount}>
        <Text variant="amount56" maxFontSizeMultiplier={1.1} color={theme.colors.text} style={styles.bs}>
          Bs
        </Text>
        <TextInput
          value={bs}
          onChangeText={(t) => onChangeCents(parseMoneyCents(t))}
          inputMode="numeric"
          placeholder="0"
          placeholderTextColor={theme.colors.textMuted}
          selectionColor={theme.colors.primary}
          maxFontSizeMultiplier={1.1}
          accessibilityLabel={error ? `Tu tarifa en bolivianos. ${error}` : 'Tu tarifa en bolivianos'}
          style={[theme.typography.amount56, styles.input, !!error && { color: theme.colors.danger }]}
        />
      </View>
      <StepButton icon="plus" label="Subir 1 boliviano" onPress={() => onBump(1)} />
    </View>
  );
}

const styles = StyleSheet.create({
  step: { width: theme.size.touchMin, height: theme.size.touchMin, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radii.pill },
  fill: { backgroundColor: theme.colors.surface2 },
  off: { opacity: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  amount: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.xs },
  bs: { letterSpacing: -1 },
  input: { color: theme.colors.text, minWidth: theme.size.touchMin, padding: 0, textAlign: 'left', letterSpacing: -1 },
});
