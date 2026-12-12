import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useReduceMotion } from '@/lib/useReduceMotion';
import { theme } from '@/theme/theme';

const { ping, dots } = theme.motion;

// Bucle 0..1 que solo corre con la pantalla en foco y sin "reducir movimiento" (el J7 es el teléfono objetivo).
function useLoop(ms: number, easing: (t: number) => number = Easing.linear, delay = 0) {
  const focused = useIsFocused();
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(0));
  const running = focused && !reduce;
  useEffect(() => {
    if (!running) return;
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing, useNativeDriver: true })),
    ]);
    anim.start();
    return () => {
      anim.stop();
      v.setValue(0);
    };
  }, [running, v, ms, easing, delay]);
  return { v, still: !running };
}

const pingEase = Easing.bezier(...theme.motion.pingEase);

// Punto con onda cada 2 s (recogida del pasajero, posición del conductor). Mide size.pulse y se centra en su contenedor.
export function PulseDot({ color }: { color: string }) {
  const { v, still } = useLoop(ping.ms, pingEase);
  const wave = still
    ? { opacity: ping.still.opacity, transform: [{ scale: ping.still.scale }] }
    : {
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [ping.opacity, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [ping.from, 1] }) }],
      };
  return (
    <View style={styles.pulse} pointerEvents="none">
      <Animated.View style={[styles.wave, { backgroundColor: color }, wave]} />
      <View style={[styles.core, { backgroundColor: color }]} />
    </View>
  );
}

function Dot({ index }: { index: number }) {
  const { v, still } = useLoop(dots.ms, Easing.linear, index * dots.step);
  // Sube a 1 en la primera mitad del ciclo y vuelve a su mínimo en la segunda.
  const opacity = still ? 1 : v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [dots.min, 1, dots.min] });
  return <Animated.View style={[styles.dot, { opacity }]} />;
}

// "..." de espera ("Buscando pedidos"). Decorativo: el texto que lo acompaña ya dice lo que pasa.
export function Dots() {
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map((i) => (
        <Dot key={i} index={i} />
      ))}
    </View>
  );
}

const CORE = theme.size.icon - 2;
const styles = StyleSheet.create({
  pulse: { width: theme.size.pulse, height: theme.size.pulse, alignItems: 'center', justifyContent: 'center' },
  wave: { ...StyleSheet.absoluteFill, borderRadius: theme.radii.pill },
  core: { width: CORE, height: CORE, borderRadius: theme.radii.pill, borderWidth: 3, borderColor: theme.colors.bg },
  dots: { flexDirection: 'row', gap: theme.spacing['2xs'] },
  dot: { width: theme.size.dotSm, height: theme.size.dotSm, borderRadius: theme.radii.pill, backgroundColor: theme.colors.textMuted },
});
