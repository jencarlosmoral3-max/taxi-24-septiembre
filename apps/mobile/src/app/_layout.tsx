import { Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, useFonts } from '@expo-google-fonts/poppins';
import { QueryClientProvider } from '@tanstack/react-query';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ErrorBoundary as RouterErrorBoundary, Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DEMO_BANNER_H, esDemo, onDemoChange } from '@/lib/demo';
import { SessionProvider, useIsAdmin, useMyPhone, useSession } from '@/lib/auth';
import { limpiarBorradorAjeno, limpiarDemoPendiente, limpiarSesionCaida, signOut } from '@/lib/googleSignIn';
import { ProfileNameSync } from '@/lib/profileName';
import { profileDoneFor } from '@/lib/profileNameCore';
import { PushSync } from '@/lib/push';
import { queryClient } from '@/lib/queryClient';
import { captureRenderError, initErrorReporting } from '@/lib/errorReporting';
import { supabase } from '@/lib/supabase';
import { LocationBanner } from '@/components/driver/LocationBanner';
import { DriverPhaseRedirect } from '@/lib/driverFlow';
import { DriverSync } from '@/lib/useDriver';
import { RideSync } from '@/lib/useRide';
import { useSlow } from '@/lib/useSlow';
import { Button, Text } from '@/components';
import { UpdateGate, useUpdateBlocked } from '@/components/UpdateGate';
import { useAppMode } from '@/store/appMode';
import { useOnboarding } from '@/store/onboarding';
import { useProfileSetup } from '@/store/profileSetup';
import { theme } from '@/theme/theme';

export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => captureRenderError(props.error), [props.error]);
  return <RouterErrorBoundary {...props} />;
}

initErrorReporting();
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    ...MaterialCommunityIcons.font,
  });
  const [timedOut, setTimedOut] = useState(false);
  const ready = loaded || !!error || timedOut; // si la fuente falla o tarda >4 s, seguir con la del sistema

  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), 4000);
    return () => clearTimeout(t);
  }, []);

  // Una demo cortada al matar la app deja stores persistidos con datos ficticios: limpiarlos antes del siguiente login.
  useEffect(() => {
    limpiarDemoPendiente().catch(() => {});
  }, []);

  // Sesión caída sin signOut(): se limpian los datos locales de esa cuenta.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((e, session) => {
      if (e === 'SIGNED_OUT') limpiarSesionCaida().catch(() => {});
      else if (session && (e === 'SIGNED_IN' || e === 'INITIAL_SESSION')) limpiarBorradorAjeno(session.user.id);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!ready) return null;
  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <SessionProvider>
          <Gate />
        </SessionProvider>
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}

// Sin sesion -> /login; con sesion y sin telefono -> /phone; si no, el resto de la app.
function Gate() {
  const insets = useSafeAreaInsets();
  const stored = useSession();
  // La app ya no crea sesiones anonimas: una vieja se cierra y se trata como sin sesion (-> /login).
  const legacyAnon = !!stored?.user.is_anonymous;
  useEffect(() => {
    if (legacyAnon) signOut().catch(() => {});
  }, [legacyAnon]);
  const session = legacyAnon ? null : stored;
  const phone = useMyPhone(session?.user.id);
  // refetch({cancelRefetch}) solo cancela si la consulta ya tiene datos: sin ellos devolvería la lectura colgada. Se cancela primero y se vuelve a pedir.
  const retryPhone = async () => {
    await queryClient.cancelQueries({ queryKey: ['my-phone', session?.user.id] });
    void phone.refetch();
  };
  const sessionLoaded = session !== undefined;
  const mode = useAppMode((s) => s.mode);
  const isAdmin = useIsAdmin();
  const seenOnboarding = useOnboarding((s) => s.seen);
  const modeHydrated = useAppMode((s) => s.hydrated);
  const onboardingHydrated = useOnboarding((s) => s.hydrated);
  const profileHydrated = useProfileSetup((s) => s.hydrated);
  // Si la hidratacion expiro sin reportar, no forzar registro a quien ya lo completo.
  // En demo el perfil cuenta como completo sin escribir en useProfileSetup (no toca el estado persistido del usuario real).
  const demo = useSyncExternalStore(onDemoChange, esDemo);
  const updateBlocked = useUpdateBlocked(!!session && !demo);
  const profileDone = useProfileSetup((s) => profileDoneFor(session?.user.id, s.nameUid, s.done)) || !profileHydrated || demo;
  const [hydrationTimedOut, setHydrationTimedOut] = useState(false);
  const storesReady = (modeHydrated && onboardingHydrated && profileHydrated) || hydrationTimedOut; // si la hidratacion no reporta en 4 s, seguir con defaults

  useEffect(() => {
    const t = setTimeout(() => setHydrationTimedOut(true), 4000);
    return () => clearTimeout(t);
  }, []);

  const ready = sessionLoaded && storesReady;
  const loadingPhone = !!session && phone.isPending && !phone.isError;
  const slow = useSlow(loadingPhone);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;
  if (loadingPhone) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.md, backgroundColor: theme.colors.bg }}>
        <ActivityIndicator color={theme.colors.primary} />
        {slow && (
          <>
            <Button label="Reintentar" variant="secondary" onPress={retryPhone} />
            <Button label="Cerrar sesión" variant="secondary" onPress={() => signOut().catch(() => Alert.alert('No se pudo cerrar sesión', 'Inténtalo de nuevo.'))} />
          </>
        )}
      </View>
    );
  }
  if (session && phone.isError && phone.data === undefined) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', gap: theme.spacing.md, padding: theme.size.screenPadding, paddingTop: insets.top + theme.size.screenPadding, paddingBottom: insets.bottom + theme.size.screenPadding, backgroundColor: theme.colors.bg }}>
        <Text variant="title20">No pudimos cargar tu cuenta</Text>
        <Text muted>Revisa tu conexión e inténtalo de nuevo.</Text>
        {/* Sin `loading`: con la lectura colgada el botón debe poder tocarse; cancela la consulta en vuelo y vuelve a pedir. */}
        <Button label={phone.isFetching ? 'Reintentando…' : 'Reintentar'} onPress={retryPhone} />
        <Button label="Cerrar sesión" variant="secondary" onPress={() => signOut().catch(() => Alert.alert('No se pudo cerrar sesión', 'Inténtalo de nuevo.'))} />
      </View>
    );
  }
  const hasSession = !!session;
  const hasPhone = !!phone.data;
  const inApp = hasSession && hasPhone && profileDone;
  return (
    <>
    {inApp && !demo && <PushSync />}
    {inApp && !demo && <ProfileNameSync />}
    {inApp && mode === 'passenger' && <RideSync />}
    {inApp && mode === 'driver' && !updateBlocked && <DriverSync />}
    {inApp && mode === 'driver' && <LocationBanner />}
    {inApp && mode === 'driver' && <DriverPhaseRedirect />}
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.bg, paddingTop: demo ? DEMO_BANNER_H : 0 } }}>
      <Stack.Protected guard={!hasSession && !seenOnboarding}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={!hasSession && seenOnboarding}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={hasSession && !hasPhone}>
        <Stack.Screen name="phone" />
      </Stack.Protected>
      <Stack.Protected guard={hasSession && hasPhone && !profileDone}>
        <Stack.Screen name="registro" />
      </Stack.Protected>
      <Stack.Protected guard={inApp}>
        <Stack.Screen name="index" />
        <Stack.Screen name="destino" />
        <Stack.Screen name="fijar-destino" />
        <Stack.Screen name="perfil" />
        <Stack.Screen name="soporte" />
        <Stack.Screen name="historial/index" />
        <Stack.Screen name="historial/[id]" />
      </Stack.Protected>
      <Stack.Protected guard={inApp && mode === 'passenger'}>
        <Stack.Screen name="viaje/tarifa" />
        <Stack.Screen name="viaje/esperando" />
        <Stack.Screen name="viaje/en-camino" />
        <Stack.Screen name="viaje/en-curso" />
        <Stack.Screen name="viaje/fin" />
        <Stack.Screen name="viaje/cancelar" />
      </Stack.Protected>
      <Stack.Protected guard={inApp && mode === 'driver'}>
        <Stack.Screen name="conductor/index" />
        <Stack.Screen name="conductor/registro" />
        <Stack.Screen name="conductor/pendiente" />
        <Stack.Screen name="conductor/solicitud" />
        <Stack.Screen name="conductor/esperando" />
        <Stack.Screen name="conductor/recoger" />
        <Stack.Screen name="conductor/en-curso" />
        <Stack.Screen name="conductor/cobro" />
        <Stack.Screen name="conductor/ganancias" />
      </Stack.Protected>
      <Stack.Protected guard={inApp && isAdmin}>
        <Stack.Screen name="sos/[id]" />
      </Stack.Protected>
      <Stack.Protected guard={__DEV__}>
        <Stack.Screen name="dev-components" />
      </Stack.Protected>
    </Stack>
    {inApp && !demo && <UpdateGate blocked={updateBlocked} />}
    {demo && (
      // Superpuesto y sin capturar toques: no tapa ningun control.
      <View pointerEvents="none" style={{ position: 'absolute', top: insets.top, left: 0, right: 0, height: DEMO_BANNER_H, zIndex: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primary }}>
        <Text variant="body14Medium" color={theme.colors.onPrimary} numberOfLines={1} maxFontSizeMultiplier={1.1}>Modo demo · datos ficticios</Text>
      </View>
    )}
    </>
  );
}
