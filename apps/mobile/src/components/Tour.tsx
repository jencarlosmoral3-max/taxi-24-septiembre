// Tour guiado (A7): pantalla oscurecida, hueco sobre el elemento real y tarjeta con el paso.
// Va en un Modal: TalkBack no alcanza lo de atrás y el "atrás" de Android llega como onRequestClose.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePermissionPrompt } from '@/lib/push';
import { holeFrom, nextStep, placeCard, type Rect, type TourId } from '@/lib/tourCore';
import { useReduceMotion } from '@/lib/useReduceMotion';
import { useOnboarding } from '@/store/onboarding';
import { theme } from '@/theme/theme';

import { Button } from './Button';
import { Text } from './Text';
import { useUpdateBlocked } from './UpdateGate';

export type ViewRef = ComponentRef<typeof View>;

export type TourStep = {
  target?: RefObject<ViewRef | null>; // el View necesita collapsable={false}; sin target la tarjeta va centrada
  title: string;
  text: string;
  example?: ReactNode;
};

type Props = { id: TourId; steps: TourStep[]; active: boolean };

// La hoja del mapa entra animada: se espera a que termine antes de medir.
const SETTLE_MS = theme.motion.sheet.ms + 130;
const REMEASURE_MS = 500; // el contenido de detrás puede moverse (texto que cambia, datos que llegan)

export function Tour({ id, steps, active }: Props) {
  const seen = useOnboarding((s) => !!s.tours[id]);
  const hydrated = useOnboarding((s) => s.hydrated);
  const markTour = useOnboarding((s) => s.markTour);
  const blocked = useUpdateBlocked(true);
  const asking = usePermissionPrompt((s) => s.asking);
  const wanted = active && hydrated && !seen && !blocked && !asking;
  const [settled, setSettled] = useState(false);
  const shown = useRef(false);

  useEffect(() => {
    if (!wanted) return;
    const t = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => {
      clearTimeout(t);
      setSettled(false);
    };
  }, [wanted]);

  // La pantalla dejó de cumplir la condición con el tour a la vista (llegó una oferta, se puso en línea): queda visto.
  useEffect(() => {
    if (active || !shown.current) return;
    shown.current = false;
    markTour(id);
  }, [active, id, markTour]);

  if (!wanted || !settled) return null;
  return (
    <Overlay
      steps={steps}
      onShown={() => (shown.current = true)}
      onClose={() => {
        // Si no se llegó a mostrar ningún paso, no cuenta como visto.
        if (shown.current) markTour(id);
        shown.current = false;
      }}
    />
  );
}

function Overlay({ steps, onShown, onClose }: { steps: TourStep[]; onShown: () => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const reduce = useReduceMotion();
  const root = useRef<ViewRef>(null);
  const card = useRef<ViewRef>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(false);
  const [at, setAt] = useState<{ index: number; hole: Rect | null } | null>(null);
  const [bodyH, setBodyH] = useState(0);
  const [actionsH, setActionsH] = useState(0);
  const [enter] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const step = steps[index];
  const ready = at?.index === index && bodyH > 0 && actionsH > 0;

  const advance = () => {
    const next = nextStep(index, steps.length);
    if (next !== null) {
      enter.setValue(0); // la tarjeta queda oculta hasta medir el paso nuevo
      return setIndex(next);
    }
    setDone(true);
    onClose();
  };
  const skip = () => {
    setDone(true);
    onClose();
  };

  // Mide el elemento del paso; si no está montado o mide 0, pasa al siguiente.
  const target = step?.target;
  const laidOut = !!size;
  useEffect(() => {
    if (!laidOut || done) return;
    let live = true;
    const put = (hole: Rect | null) =>
      setAt((prev) => (prev && prev.index === index && JSON.stringify(prev.hole) === JSON.stringify(hole) ? prev : { index, hole }));
    const measure = () => {
      if (!target) return put(null);
      const el = target.current;
      if (!el) return advance();
      // El origen se mide igual que el elemento: así no importa la barra de estado.
      root.current?.measureInWindow((x, y) =>
        el.measureInWindow((ex, ey, w, h) => {
          if (!live) return;
          const hole = holeFrom({ x: ex, y: ey, width: w, height: h }, { x: x || 0, y: y || 0 }, theme.spacing['2xs']);
          if (hole) put(hole);
          else advance();
        }),
      );
    };
    const first = setTimeout(measure, 0);
    const again = setInterval(measure, REMEASURE_MS);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(again);
    };
  }, [index, target, laidOut, done, width, height, fontScale]); // eslint-disable-line react-hooks/exhaustive-deps -- advance solo depende de index

  // Entrada de la tarjeta, foco de TalkBack y anuncio del paso.
  useEffect(() => {
    if (!ready || done) return;
    onShown();
    const focus = setTimeout(() => card.current && AccessibilityInfo.sendAccessibilityEvent(card.current, 'focus'), 100);
    enter.setValue(reduce ? 1 : 0);
    const anim = Animated.timing(enter, { toValue: 1, duration: theme.motion.rise.ms, easing: Easing.bezier(...theme.motion.ease), useNativeDriver: true });
    if (!reduce) anim.start();
    return () => {
      clearTimeout(focus);
      anim.stop();
    };
  }, [index, ready, done, reduce, enter]); // eslint-disable-line react-hooks/exhaustive-deps -- onShown es estable en efecto

  useEffect(() => {
    if (reduce || done) return;
    const half = (toValue: number) => Animated.timing(pulse, { toValue, duration: 800, useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([half(1), half(0)]));
    loop.start();
    return () => {
      loop.stop();
      pulse.setValue(0);
    };
  }, [reduce, done, pulse]);

  if (done || !step) return null;
  const hole = at?.index === index ? at.hole : null;
  const natural = bodyH + actionsH + theme.spacing.md + theme.spacing.xs; // alto sin recortar: relleno de arriba y de abajo
  const place = size ? placeCard(hole, natural, size.height, insets, theme.spacing.md) : null;
  const veil = Math.max(width, height) * 1.5; // alcanza los bordes de la pantalla desde cualquier hueco
  const holeRadius = hole && Math.abs(hole.width - hole.height) < 2 ? theme.radii.pill : theme.radii.sheet;
  const arrowLeft = hole && size ? Math.min(Math.max(hole.x + hole.width / 2 - theme.spacing.md - ARROW / 2, theme.spacing.md), size.width - theme.spacing.md * 2 - theme.spacing.md - ARROW) : 0;
  const progress = `Paso ${index + 1} de ${steps.length}`;

  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={skip}>
      <View ref={root} collapsable={false} style={styles.root} onLayout={(e) => setSize(e.nativeEvent.layout)}>
        <View style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {hole ? (
            <>
              {/* Un marco: el borde es el velo y su interior redondeado, el hueco. */}
              <View
                style={[
                  styles.frame,
                  { top: hole.y - veil, left: hole.x - veil, width: hole.width + veil * 2, height: hole.height + veil * 2, borderWidth: veil, borderRadius: holeRadius + veil },
                ]}
              />
              <Animated.View
                style={[
                  styles.ring,
                  { top: hole.y, left: hole.x, width: hole.width, height: hole.height, borderRadius: holeRadius },
                  {
                    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }),
                    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }) }],
                  },
                ]}
              />
            </>
          ) : (
            <View style={[styles.dim, StyleSheet.absoluteFill]} />
          )}
        </View>

        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.card,
            place && { top: place.top, maxHeight: place.maxHeight },
            { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [theme.motion.rise.rise, 0] }) }] },
          ]}
        >
          {!!place?.side && <View style={[styles.arrow, { left: arrowLeft }, place.side === 'above' ? styles.arrowDown : styles.arrowUp]} />}
          <ScrollView key={index} style={styles.scroll} bounces={false} onContentSizeChange={(_, h) => setBodyH(h)}>
            <View style={styles.body}>
              <View ref={card} collapsable={false} accessible accessibilityLabel={`${progress}. ${step.title}. ${step.text}`} style={styles.copy}>
                <Text variant="title20">{step.title}</Text>
                <Text muted>{step.text}</Text>
              </View>
              {step.example}
              <View style={styles.progress} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <Text variant="body14" muted>{index + 1} de {steps.length}</Text>
                <View style={styles.bars}>
                  {steps.map((s, i) => (
                    <View key={s.title} style={[styles.bar, i <= index && styles.barOn]} />
                  ))}
                </View>
              </View>
            </View>
          </ScrollView>
          <View style={styles.actions} onLayout={(e) => setActionsH(e.nativeEvent.layout.height)}>
            <Button label="Saltar" accessibilityLabel="Saltar el tutorial" variant="text" labelColor={theme.colors.textMuted} onPress={skip} />
            <Button label={nextStep(index, steps.length) === null ? 'Entendido' : 'Siguiente'} onPress={advance} style={styles.next} />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const ARROW = theme.spacing.md;
const styles = StyleSheet.create({
  root: { flex: 1 },
  dim: { position: 'absolute', backgroundColor: theme.colors.scrim },
  frame: { position: 'absolute', borderColor: theme.colors.scrim },
  ring: { position: 'absolute', borderWidth: 2, borderColor: theme.colors.text },
  card: {
    position: 'absolute',
    left: theme.spacing.md,
    right: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.card,
    paddingTop: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    paddingBottom: theme.spacing.xs,
  },
  arrow: { position: 'absolute', width: ARROW, height: ARROW, borderRadius: 3, backgroundColor: theme.colors.surface, transform: [{ rotate: '45deg' }] },
  arrowDown: { bottom: -ARROW / 2 + 2 },
  arrowUp: { top: -ARROW / 2 + 2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: theme.spacing.sm, paddingBottom: theme.spacing.xs },
  copy: { gap: theme.spacing['2xs'] },
  progress: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  bars: { flex: 1, flexDirection: 'row', gap: theme.spacing['2xs'] },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: theme.colors.border },
  barOn: { backgroundColor: theme.colors.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.xs },
  next: { minHeight: theme.size.touchMin, borderRadius: theme.radii.field, marginLeft: 'auto' },
});
