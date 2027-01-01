import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Keyboard, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReduceMotion } from '@/lib/useReduceMotion';
import { theme } from '@/theme/theme';

type Props = {
  children: ReactNode; // contenido: se desplaza si no entra
  footer?: ReactNode; // acción principal: fija abajo
  above?: ReactNode; // controles sobre el borde superior de la hoja (p. ej. centrar)
  maxHeight?: number; // tope de la hoja; por defecto 75 % de la pantalla
  animateKey?: string; // al cambiar vuelve a entrar (cambio de estado)
  avoidKeyboard?: boolean; // con campos de texto: la hoja sube sobre el teclado (la ventana no se redimensiona)
};

const { sheet } = theme.motion;
const ease = Easing.bezier(...theme.motion.ease);

// Alto del teclado abierto; 0 con `on` apagado o teclado cerrado.
function useKeyboardHeight(on: boolean) {
  const [h, setH] = useState(0);
  useEffect(() => {
    if (!on) return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setH(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [on]);
  return on ? h : 0;
}

// Hoja inferior del mapa: pegada al borde, sin modal ni fondo oscurecido; el mapa sigue a la vista.
export function MapSheet({ children, footer, above, maxHeight, animateKey, avoidKeyboard }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const kb = useKeyboardHeight(!!avoidKeyboard);
  const [t] = useState(() => new Animated.Value(0));

  useEffect(() => {
    t.setValue(0);
    // Con movimiento reducido dura 0, no setValue(1): cortar la animación nativa deja corrido el layout que mide el tour.
    const anim = Animated.timing(t, { toValue: 1, duration: reduce ? 0 : sheet.ms, easing: ease, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [animateKey, reduce, t]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.root, { bottom: kb, opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [sheet.rise, 0] }) }] }]}
    >
      {!!above && (
        <View pointerEvents="box-none" style={styles.above}>
          {above}
        </View>
      )}
      <View style={[styles.sheet, { maxHeight: Math.min(maxHeight ?? height * 0.75, height - kb - insets.top - theme.spacing.xl), paddingBottom: (kb ? 0 : insets.bottom) + theme.spacing.md }]}>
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
