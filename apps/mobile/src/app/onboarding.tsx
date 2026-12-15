import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text, TripRoute } from '@/components';
import { formatMoney } from '@/lib/money';
import { useAppMode } from '@/store/appMode';
import { useOnboarding } from '@/store/onboarding';
import { theme } from '@/theme/theme';

const SLIDES = [
  { art: 'route', title: 'Pide tu taxi', body: 'Elige a dónde vas y te conectamos con taxis cerca de ti.' },
  { art: 'fare', title: 'Ofrece tu tarifa', body: 'Tú propones la tarifa y los conductores te responden.' },
  { art: 'verified', title: 'Conductores del sindicato verificados', body: 'Todos están registrados y aprobados por el sindicato.' },
] as const;

type Art = (typeof SLIDES)[number]['art'];

const CHECKS = ['Nombre y foto', 'Placa del vehículo', 'N.º de socio'];

// Dibujos de lo que se ve de verdad en la app (recorrido, tarifa, datos del conductor), armados con los mismos componentes.
function SlideArt({ art }: { art: Art }) {
  return (
    <View style={styles.art} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {art === 'route' && <TripRoute origin="Tu ubicación" destination="Tu destino" />}
      {art === 'fare' && (
        <View style={styles.fare}>
          <View style={styles.stepDot}>
            <MaterialCommunityIcons name="minus" size={theme.size.icon + 4} color={theme.colors.text} />
          </View>
          <Text variant="amount56">{formatMoney(1500)}</Text>
          <View style={styles.stepDot}>
            <MaterialCommunityIcons name="plus" size={theme.size.icon + 4} color={theme.colors.text} />
          </View>
        </View>
      )}
      {art === 'verified' && (
        <View style={styles.checks}>
          {CHECKS.map((c) => (
            <View key={c} style={styles.check}>
              <MaterialCommunityIcons name="shield-check" size={theme.size.icon + 2} color={theme.colors.success} />
              <Text variant="body16Medium">{c}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

export default function Onboarding() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const markSeen = useOnboarding((s) => s.markSeen);
  const setMode = useAppMode((s) => s.setMode);
  const list = useRef<FlatList>(null);
  const [page, setPage] = useState(0);
  const last = page === SLIDES.length - 1;

  // Android no dispara onMomentumScrollEnd con scrollToIndex programático.
  const next = () => {
    if (last) return markSeen();
    list.current?.scrollToIndex({ index: page + 1 });
    setPage(page + 1);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + theme.spacing.md }]}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Saltar" onPress={markSeen} style={styles.skip}>
          <Text variant="body16Medium" muted>
            Saltar
          </Text>
        </Pressable>
      </View>
      <FlatList
        ref={list}
        data={SLIDES}
        keyExtractor={(s) => s.title}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item, index }) => (
          <ScrollView style={{ width }} contentContainerStyle={styles.slide}>
            <SlideArt art={item.art} />
            <View accessible accessibilityLabel={`Paso ${index + 1} de ${SLIDES.length}. ${item.title}. ${item.body}`} style={styles.copy}>
              <Text variant="title24" accessibilityRole="header">
                {item.title}
              </Text>
              <Text muted>{item.body}</Text>
            </View>
          </ScrollView>
        )}
      />
      <View style={styles.footer}>
        <View style={styles.dots} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {SLIDES.map((s, i) => (
            <View key={s.title} style={[styles.dot, i === page && styles.dotActive]} />
          ))}
        </View>
        <Button label={last ? 'Empezar' : 'Siguiente'} onPress={next} />
        {last && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setMode('driver'); // tras iniciar sesion y completar el perfil, el inicio lleva al registro de conductor
              markSeen();
            }}
            style={styles.driverLink}
          >
            <Text variant="body14Medium" color={theme.colors.primary} style={styles.center}>
              ¿Eres conductor del sindicato? Regístrate aquí
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  top: { alignItems: 'flex-end', paddingHorizontal: theme.spacing.sm },
  skip: { minHeight: theme.size.touchMin, minWidth: theme.size.touchMin, paddingHorizontal: theme.spacing.md, alignItems: 'center', justifyContent: 'center' },
  slide: { flexGrow: 1, justifyContent: 'center', gap: theme.spacing['2xl'], paddingHorizontal: theme.size.screenPadding },
  art: { minHeight: 160, justifyContent: 'center', padding: theme.spacing.xl, borderRadius: theme.radii.sheet, backgroundColor: theme.colors.surface },
  copy: { gap: theme.spacing.xs },
  fare: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepDot: { width: theme.size.touchMin, height: theme.size.touchMin, borderRadius: theme.radii.pill, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border, alignItems: 'center', justifyContent: 'center' },
  checks: { gap: theme.spacing.md },
  check: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  center: { textAlign: 'center' },
  driverLink: { minHeight: theme.size.touchMin, justifyContent: 'center' },
  footer: { gap: theme.spacing.md, paddingHorizontal: theme.size.screenPadding },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: theme.spacing.xs },
  dot: { width: theme.spacing.xs, height: theme.spacing.xs, borderRadius: theme.radii.pill, backgroundColor: theme.colors.border },
  dotActive: { backgroundColor: theme.colors.primary, width: theme.spacing.xl },
});
