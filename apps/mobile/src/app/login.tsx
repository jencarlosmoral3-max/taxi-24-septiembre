import { useRef, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components';
import { entrarDemo, signInWithGoogle } from '@/lib/googleSignIn';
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

  const entrando = useRef(false); // evita doble toque mientras se revisa el almacenamiento
  const onDemo = async () => {
    if (entrando.current) return;
    entrando.current = true;
    setError(null);
    try {
      if ((await entrarDemo()) === 'sesion') setError('Hay una sesión guardada en este teléfono. Conéctate a internet y vuelve a abrir la app.');
    } finally {
      entrando.current = false;
    }
  };

  return (
    <View style={[styles.container, { paddingBottom: insets.bottom + theme.spacing.xl, paddingTop: insets.top }]}>
      <View style={styles.hero}>
        <Image
          source={require('../../assets/images/vyro-wordmark-light.png')}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="Vyro"
        />
        <Text muted>Tu taxi, a tu precio.</Text>
      </View>
      <View style={styles.actions}>
        {!!error && (
          <Text variant="body14" color={theme.colors.danger} accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        )}
        {cancels >= 2 && (
          <Text variant="body14" muted style={styles.helpText}>
            Si no se abrió Google o no volvió a la app, inténtalo de nuevo.
          </Text>
        )}
        <Text variant="body14" muted style={styles.helpText}>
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
        <Button label="Probar la app (demo)" variant="secondary" onPress={onDemo} disabled={loading} />
        {!!helpUrl && (
          <Pressable accessibilityRole="link" onPress={() => Linking.openURL(helpUrl).catch(() => setError('No pudimos abrir WhatsApp. Inténtalo de nuevo.'))} style={styles.help}>
            <Text variant="body14Medium" color={theme.colors.primary} style={styles.helpText}>
              ¿Problemas para entrar? Escribe al sindicato
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm },
  logo: { width: 200, height: 73 },
  actions: { gap: theme.spacing.md },
  error: { textAlign: 'center' },
  helpText: { textAlign: 'center' },
  help: { minHeight: theme.size.touchMin, justifyContent: 'center' },
});
