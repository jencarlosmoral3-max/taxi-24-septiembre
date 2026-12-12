import { useState } from 'react';
import { Animated } from 'react-native';

import { useReduceMotion } from '@/lib/useReduceMotion';
import { theme } from '@/theme/theme';

const { press } = theme.motion;

// Presión de botones: escala .97 en 90 ms con driver nativo; con "reducir movimiento" solo baja la opacidad.
export function usePressScale() {
  const [v] = useState(() => new Animated.Value(0));
  const reduce = useReduceMotion();
  const to = (toValue: number) => Animated.timing(v, { toValue, duration: press.ms, useNativeDriver: true }).start();
  return {
    style: {
      opacity: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.85] }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, reduce ? 1 : press.scale] }) }],
    },
    onPressIn: () => to(1),
    onPressOut: () => to(0),
  };
}
