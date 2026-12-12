import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReduceMotion } from '@/lib/useReduceMotion';
import { theme } from '@/theme/theme';

type Props = {
  children: ReactNode; // contenido: se desplaza si no entra
  footer?: ReactNode; // acción principal: fija abajo
  above?: ReactNode; // controles sobre el borde superior de la hoja (p. ej. centrar)
  maxHeight?: number; // tope de la hoja; por defecto 75 % de la pantalla
  animateKey?: string; // al cambiar vuelve a entrar (cambio de estado)
};

const { sheet } = theme.motion;
const ease = Easing.bezier(...theme.motion.ease);

// Hoja inferior del mapa: pegada al borde, sin modal ni fondo oscurecido; el mapa sigue a la vista.
export function MapSheet({ children, footer, above, maxHeight, animateKey }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduce) {
      t.setValue(1);
      return;
    }
    t.setValue(0);
    const anim = Animated.timing(t, { toValue: 1, duration: sheet.ms, easing: ease, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [animateKey, reduce, t]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.root, { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [sheet.rise, 0] }) }] }]}
    >
      {!!above && (
        <View pointerEvents="box-none" style={styles.above}>
          {above}
        </View>
      )}
      <View style={[styles.sheet, { maxHeight: maxHeight ?? height * 0.75, paddingBottom: insets.bottom + theme.spacing.md }]}>
        <View style={styles.handle} />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bounces={false}>
          {children}
        </ScrollView>
        {!!footer && <View style={styles.footer}>{footer}</View>}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  above: { alignItems: 'flex-end', paddingHorizontal: theme.spacing.sm, paddingBottom: theme.spacing.sm },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radii.sheet,
    borderTopRightRadius: theme.radii.sheet,
    paddingTop: theme.spacing.lg,
    paddingHorizontal: theme.spacing.md,
  },
  handle: {
    position: 'absolute',
    top: theme.spacing.xs,
    alignSelf: 'center',
    width: theme.size.handleWidth,
    height: theme.size.handleHeight,
    borderRadius: theme.size.handleHeight / 2,
    backgroundColor: theme.colors.border,
  },
  scroll: { flexGrow: 0 },
  content: { gap: theme.spacing.sm },
  footer: { gap: theme.spacing.sm, paddingTop: theme.spacing.sm },
});
