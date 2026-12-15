import Constants from 'expo-constants';
import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { Alert, Linking, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { goOfflineNow, stopBackgroundLocation, useDriverLocal } from '@/lib/useDriver';
import { getMinVersionCode } from '@/lib/rides';
import { isProtectedRoute, needsUpdate } from '@/lib/versionCore';
import { unionWhatsAppUrl } from '@/lib/unionContact';
import { theme } from '@/theme/theme';

import { Button } from './Button';
import { Text } from './Text';

const UPDATE_URL = process.env.EXPO_PUBLIC_UPDATE_URL || null;

// Pantalla bloqueante "Actualiza Vyro" cuando el versionCode instalado es menor al mínimo de app_config.
// Se monta solo con sesión y fuera de demo. Sin red o sin mínimo: no bloquea. Viaje en curso y SOS: no se tapan.
// `data` se usa aunque la última lectura haya fallado (isError): conserva el último mínimo bueno.
export function useUpdateBlocked(enabled: boolean): boolean {
  const pathname = usePathname();
  const min = useQuery({ queryKey: ['min-version-code'], staleTime: 10 * 60_000, queryFn: getMinVersionCode, enabled }).data;
  return enabled && needsUpdate(Constants.expoConfig?.android?.versionCode, min) && !isProtectedRoute(pathname);
}

export function UpdateGate({ blocked }: { blocked: boolean }) {
  const insets = useSafeAreaInsets();
  const online = useDriverLocal((s) => s.online);
  // Bloqueado y en línea: el conductor queda fuera de línea (DriverSync ya no se monta).
  useEffect(() => {
    if (!blocked || !online) return;
    stopBackgroundLocation();
    useDriverLocal.getState().setOnline(false);
    goOfflineNow().catch(() => {});
  }, [blocked, online]);
  if (!blocked) return null;

  const url = UPDATE_URL ?? unionWhatsAppUrl('Hola, mi Vyro necesita actualizarse. ¿Me envían el enlace de la nueva versión?');
  const open = () => url && Linking.openURL(url).catch(() => Alert.alert('No pudimos abrirlo', 'Inténtalo de nuevo.'));
  return (
    <View
      accessibilityViewIsModal
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 20, justifyContent: 'center', gap: theme.spacing.md, padding: theme.size.screenPadding, paddingTop: insets.top + theme.size.screenPadding, paddingBottom: insets.bottom + theme.size.screenPadding, backgroundColor: theme.colors.bg }}
    >
      <Text variant="title20" accessibilityRole="header">Actualiza Vyro</Text>
      <Text muted>Esta versión de Vyro ya no funciona bien y tienes que instalar la nueva para seguir usándola. Descárgala, instálala y vuelve a abrir la app.</Text>
      {url ? (
        <Button label={UPDATE_URL ? 'Descargar la nueva versión' : 'Pedir la nueva versión al sindicato'} accessibilityLabel="Descargar la nueva versión de Vyro" onPress={open} />
      ) : (
        <Text muted>Escribe al sindicato para recibir la nueva versión.</Text>
      )}
    </View>
  );
}
