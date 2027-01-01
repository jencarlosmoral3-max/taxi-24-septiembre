import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

import { useReduceMotion } from '@/lib/useReduceMotion';
import { theme } from '@/theme/theme';

const { rise } = theme.motion;
const ease = Easing.bezier(...theme.motion.ease);

// Fila que entra subiendo 16 dp y apareciendo, escalonada por posición (tope 200 ms). Solo al montarse: las filas ya presentes no se repiten.
export function Rise({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    // Con movimiento reducido dura 0, no setValue(1): cortar la animación nativa deja corrido el layout medido (ver MapSheet).
    const anim = Animated.timing(t, { toValue: 1, duration: reduce ? 0 : rise.ms, delay: reduce ? 0 : Math.min(index * rise.stagger, rise.staggerMax), easing: ease, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [reduce, t]); // eslint-disable-line react-hooks/exhaustive-deps -- el escalón solo vale al montar
  return <Animated.View style={[style, { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [rise.rise, 0] }) }] }]}>{children}</Animated.View>;
}
