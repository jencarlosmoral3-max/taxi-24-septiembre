import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components';
import { MyQrSection } from '@/components/driver/MyQrSection';
import { TrustedContactSection } from '@/components/TrustedContactSection';
import { CommonScreen, Group, ListRow } from '@/components/CommonScreen';
import { maskPhone } from '@/lib/commonExtras';
import { modeSwitchGate } from '@/lib/rideCore';
import { useActiveRide } from '@/lib/useRide';
import { useMyPhone, useSession } from '@/lib/auth';
import { openUrl } from '@/lib/driverFlow';
import { signOut } from '@/lib/googleSignIn';
import { LEGAL_BASE_URL } from '@/lib/tripShare';
import { useApplicationState, useDriverApplication, useDriverLocal, useDriverPhase } from '@/lib/useDriver';
import { supabase } from '@/lib/supabase';
import { useAppMode, type AppMode } from '@/store/appMode';
import { useOnboarding } from '@/store/onboarding';
import { useMyName } from '@/lib/profileName';
import { localNameFor } from '@/lib/profileNameCore';
import { useProfileSetup } from '@/store/profileSetup';
import { theme } from '@/theme/theme';

const MODES: { mode: AppMode; label: string }[] = [
  { mode: 'passenger', label: 'Pasajero' },
  { mode: 'driver', label: 'Conductor' },
];

export default function Perfil() {
  const router = useRouter();
  const session = useSession();
  const phone = useMyPhone(session?.user.id).data;
  const app = useDriverApplication();
  const isDriver = !!app.data; // con solicitud de conductor hay documentos y vehiculo que borrar
  const mayBeDriver = isDriver || app.isPending || app.isError; // sin saberlo, el aviso incluye los documentos
  const approved = useApplicationState().state === 'approved';
  const { mode, setMode } = useAppMode();
  const online = useDriverLocal((s) => s.online);
  const phase = useDriverPhase().phase;
  const { rawStatus, unknown: rideUnknown, refetch: refetchRide } = useActiveRide(); // lee el caché que mantiene RideSync
  const setupName = useProfileSetup((s) => localNameFor(session?.user.id, s.nameUid, s.name));
  const serverName = useMyName(session?.user.id).data; // una sola fuente: el servidor; el dispositivo y Google solo si aún no hay
  const name = serverName || setupName || (session?.user.user_metadata?.full_name as string | undefined) || 'Pasajero';

  const pick = (m: AppMode) => {
    if (m === mode) return;
    // setMode antes de navegar: index.tsx redirige a /conductor si es conductor; ir directo a /conductor corre contra el guard.
    const apply = () => {
      setMode(m);
      router.replace('/');
    };
    if (m === 'passenger' && mode === 'driver') {
      if (phase !== 'idle' && phase !== 'incoming') return Alert.alert(phase === 'waiting' ? 'Tienes una oferta activa' : 'Termina tu viaje antes de cambiar de modo', 'Tienes una oferta activa, un viaje en curso o un cobro pendiente.', [{ text: 'Entendido' }]);
      if (online) {
        return Alert.alert('Te pondrás fuera de línea', 'Si cambias a modo Pasajero dejarás de recibir pedidos.', [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Cambiar', onPress: apply },
        ]);
      }
    }
    if (m === 'driver' && mode === 'passenger') {
      const gate = modeSwitchGate(rawStatus, rideUnknown);
      if (gate === 'open') return Alert.alert('Termina tu viaje antes de cambiar de modo', 'Tienes un viaje en curso o pendiente. Al pasar a modo Conductor perderías el PIN, los avisos y el SOS.', [{ text: 'Entendido' }]);
      if (gate === 'unknown') {
        void refetchRide(); // sin lectura del viaje: se relee para que el siguiente toque pueda decidir
        return Alert.alert('No pudimos revisar tu viaje', 'Revisa tu conexión e inténtalo de nuevo en unos segundos.', [{ text: 'Entendido' }]);
      }
    }
    if (m !== 'driver' || isDriver) return apply(); // quien ya es conductor no necesita el aviso
    Alert.alert('Cambiar a modo conductor', 'Tendrás que registrar tu vehículo si aún no lo hiciste.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cambiar', onPress: apply },
    ]);
  };

  const replayTours = () => {
    useOnboarding.getState().resetTours();
    // Volver sin remontar el inicio: remontarlo pisaría el punto de recogida elegido a mano.
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/');
  };

  const confirmSignOut = () =>
    Alert.alert('Cerrar sesión', '¿Quieres salir de tu cuenta?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', style: 'destructive', onPress: () => signOut().catch(() => Alert.alert('No se pudo cerrar sesión', 'Inténtalo de nuevo.')) },
    ]);

  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteAccount = async () => {
    setDeleting(true);
    setDeleteError(null);
    // invoke no rechaza: devuelve { error }. El cliente corta a los 90 s (lib/supabase.ts); sin respuesta HTTP no se sabe si el servidor borro la cuenta.
    const { error } = await supabase.functions.invoke('delete-account');
    if (error) {
      setDeleting(false);
      const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
      setDeleteError(
        body?.error === 'active_ride'
          ? 'Tienes un viaje en curso o pendiente. Termínalo o cancélalo antes de eliminar tu cuenta.'
          : error.name === 'FunctionsFetchError'
            ? 'No pudimos confirmar la eliminación. Revisa tu conexión y vuelve a intentarlo.'
            : 'No se pudo eliminar la cuenta. Inténtalo de nuevo.',
      );
      return;
    }
    // La cuenta ya no existe en el servidor: signOut avisa fuera de línea y desregistra push (mejor esfuerzo), cierra la sesión y limpia los datos locales.
    await signOut().catch(() => supabase.auth.signOut({ scope: 'local' }).catch(() => {}));
    router.replace('/');
  };

  const confirmDelete = () =>
    Alert.alert(
      'Eliminar cuenta',
      `Esta acción es permanente y no se puede deshacer. Se borrarán tus datos personales (nombre, teléfono, foto, contacto de confianza) y los comentarios que escribiste.${isDriver ? ' También se borran tus documentos de conductor y tu QR de cobro, y dejarás de ser conductor del sindicato.' : mayBeDriver ? ' Si te registraste como conductor, también se borran tus documentos.' : ''}\n\nSe conservan los viajes (origen, destino y recorrido), las calificaciones y las alertas SOS, sin tu nombre, como registro de seguridad del sindicato.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar mi cuenta', style: 'destructive', onPress: deleteAccount },
      ],
    );

  const initial = (name.trim()[0] ?? 'V').toUpperCase();
  return (
    <CommonScreen title="Perfil y ajustes">
      <View style={styles.head}>
        <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text variant="title20" color={theme.colors.onPrimary}>
            {initial}
          </Text>
        </View>
        <View style={styles.who}>
          <Text variant="title18" numberOfLines={2}>{name}</Text>
          <Text variant="body14" muted accessibilityLabel={phone ? `Teléfono terminado en ${phone.replace(/\D/g, '').slice(-3)}` : undefined}>{phone ? maskPhone(phone) : 'Sin teléfono de contacto'}</Text>
        </View>
        <Button label="Editar" accessibilityLabel="Editar nombre y celular" variant="pill" onPress={() => router.push('/editar-datos')} style={styles.edit} />
      </View>

      <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Modo de la app">
        {MODES.map((m) => {
          const on = m.mode === mode;
          return (
            <Pressable key={m.mode} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => pick(m.mode)} style={[styles.seg, on && styles.segOn]}>
              <Text variant="body16Medium" color={on ? theme.colors.onPrimary : theme.colors.text}>
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {mode === 'passenger' && <TrustedContactSection />}
      {mode === 'driver' && approved && <MyQrSection />}
      <Group>
        <ListRow icon="history" label="Historial" onPress={() => router.push('/historial')} />
        <ListRow icon="lifebuoy" label="Soporte" onPress={() => router.push('/soporte')} />
        {/* En línea el tour del conductor no se abre: la fila no haría nada. */}
        {!(mode === 'driver' && online) && <ListRow icon="school-outline" label="Ver tutorial" onPress={replayTours} />}
        <ListRow icon="shield-lock-outline" label="Política de privacidad" onPress={() => openUrl(`${LEGAL_BASE_URL}privacidad/`)} />
        <ListRow icon="file-document-outline" label="Términos de uso" onPress={() => openUrl(`${LEGAL_BASE_URL}terminos/`)} />
        <ListRow icon="logout" label="Cerrar sesión" onPress={confirmSignOut} />
      </Group>
      {deleteError && (
        <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger}>
          {deleteError}
        </Text>
      )}
      <Button label="Eliminar cuenta" variant="text" labelColor={theme.colors.danger} loading={deleting} onPress={confirmDelete} />

      <Text variant="body14" muted style={styles.version}>
        Vyro {Constants.expoConfig?.version ?? ''}{Constants.expoConfig?.android?.versionCode ? ` (${Constants.expoConfig.android.versionCode})` : ''}
      </Text>
    </CommonScreen>
  );
}

const AVATAR = theme.size.touchMin + theme.spacing.xs;
const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: theme.radii.pill, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  who: { flex: 1 },
  edit: { alignSelf: 'center' },
  segment: { flexDirection: 'row', backgroundColor: theme.colors.surface, borderRadius: theme.radii.pill, padding: theme.spacing['2xs'] },
  seg: { flex: 1, minHeight: theme.size.touchMin, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radii.pill },
  segOn: { backgroundColor: theme.colors.primary },
  version: { textAlign: 'center' },
});
