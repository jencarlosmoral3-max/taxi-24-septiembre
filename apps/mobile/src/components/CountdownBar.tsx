import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useReduceMotion } from '@/lib/useReduceMotion';
import { theme } from '@/theme/theme';

type Props = {
  remainingMs: number; // lo que queda ahora
  totalMs: number; // vigencia completa (la barra parte llena)
  resetKey?: unknown; // al cambiar (oferta nueva, vigencia renovada) la barra se vuelve a anclar
};

// Barra de cuenta regresiva: una sola animación lineal scaleX hasta 0 (driver nativo), anclada con el valor del servidor.
// Con "reducir movimiento" no anima: se reposiciona con cada nuevo `remainingMs`. Decorativa: el texto del contador ya lo dice.
export function CountdownBar({ remainingMs, totalMs, resetKey }: Props) {
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(1));
  const frac = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  useEffect(() => {
    v.setValue(frac);
    if (reduce || frac === 0) return;
    const anim = Animated.timing(v, { toValue: 0, duration: remainingMs, easing: Easing.linear, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
    // Solo se reancla al cambiar la clave o "reducir movimiento"; con el reloj corriendo no se reinicia cada segundo.
  }, [resetKey, reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (reduce) v.setValue(frac);
  }, [reduce, frac, v]);
  return (
    <View style={styles.track} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {/* transformOrigin left: la barra se consume hacia la izquierda. */}
      <Animated.View style={[styles.fill, { transform: [{ scaleX: v }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 3, borderRadius: 2, backgroundColor: theme.colors.border, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFill, backgroundColor: theme.colors.text, transformOrigin: 'left' },
});
