import { useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { signInWithGoogle } from '@/lib/googleSignIn';
import { LEGAL_BASE_URL } from '@/lib/tripShare';
import { unionWhatsAppUrl } from '@/lib/unionContact';
import { theme } from '@/theme/theme';

const ERRORS = {
  network: 'Sin conexión. Revisa tu internet e inténtalo de nuevo.',
  deleted: 'Esta cuenta fue eliminada.',
  error: 'No pudimos iniciar sesión. Inténtalo de nuevo.',
} as const;

export default function Login() {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancels, setCancels] = useState(0);

  const helpUrl = unionWhatsAppUrl('Hola, tengo problemas para entrar a Vyro.');

  const onPress = async () => {
    setLoading(true);
    setError(null);
    const r = await signInWithGoogle();
    setLoading(false);
    setCancels(r === 'cancelled' ? cancels + 1 : 0);
    if (r === 'network' || r === 'error' || r === 'deleted') setError(ERRORS[r]); // 'cancelled' no muestra nada; 'ok' lo redirige el gate
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={styles.hero} bounces={false}>
        <Image source={require('../../assets/images/vyro-wordmark-light.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="Vyro" />
        <Text variant="title20" style={styles.center}>
          Tu taxi, a tu precio.
        </Text>
        <Text muted style={styles.center}>
          Ofreces la tarifa y los conductores del sindicato te responden.
        </Text>
      </ScrollView>
      <View style={[styles.sheet, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        {!!error && (
          <Text variant="body14" color={theme.colors.danger} accessibilityLiveRegion="polite" style={styles.center}>
            {error}
          </Text>
        )}
        {cancels >= 2 && (
          <Text variant="body14" muted style={styles.center}>
            Si no se abrió Google o no volvió a la app, inténtalo de nuevo.
          </Text>
        )}
        <Text variant="body14" muted style={styles.center}>
          Al continuar aceptas los{' '}
          <Text variant="body14Medium" color={theme.colors.primary} accessibilityRole="link" onPress={() => Linking.openURL(`${LEGAL_BASE_URL}terminos/`).catch(() => {})}>
            Términos
          </Text>{' '}
          y la{' '}
          <Text variant="body14Medium" color={theme.colors.primary} accessibilityRole="link" onPress={() => Linking.openURL(`${LEGAL_BASE_URL}privacidad/`).catch(() => {})}>
            Política de privacidad
          </Text>
          .
        </Text>
        <Button label="Continuar con Google" onPress={onPress} loading={loading} />
        {!!helpUrl && (
          <Button
            label="¿Problemas para entrar? Escribe al sindicato"
            variant="text"
            labelColor={theme.colors.primary}
            onPress={() => Linking.openURL(helpUrl).catch(() => setError('No pudimos abrir WhatsApp. Inténtalo de nuevo.'))}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.bg },
  hero: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.size.screenPadding },
  logo: { width: 200, height: 73, marginBottom: theme.spacing.md },
  center: { textAlign: 'center' },
  sheet: {
    gap: theme.spacing.sm,
    paddingTop: theme.spacing.xl,
    paddingHorizontal: theme.size.screenPadding,
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radii.sheet,
    borderTopRightRadius: theme.radii.sheet,
  },
});
