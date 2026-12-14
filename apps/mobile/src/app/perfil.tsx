import { MaterialCommunityIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components';
import { MyQrSection } from '@/components/driver/MyQrSection';
import { TrustedContactSection } from '@/components/TrustedContactSection';
import { CommonScreen, rowStyles } from '@/components/CommonScreen';
import { maskPhone } from '@/lib/commonExtras';
import { modeSwitchGate } from '@/lib/rideCore';
import { useActiveRide } from '@/lib/useRide';
import { useMyPhone, useSession } from '@/lib/auth';
import { signOut } from '@/lib/googleSignIn';
import { useApplicationState, useDriverApplication, useDriverLocal, useDriverPhase } from '@/lib/useDriver';
import { supabase } from '@/lib/supabase';
import { useAppMode, type AppMode } from '@/store/appMode';
import { useMyName } from '@/lib/profileName';
import { localNameFor } from '@/lib/profileNameCore';
import { useProfileSetup } from '@/store/profileSetup';
import { theme } from '@/theme/theme';

const MODES: { mode: AppMode; label: string }[] = [
  { mode: 'passenger', label: 'Pasajero' },
  { mode: 'driver', label: 'Conductor' },
];

function Row({ icon, label, onPress, danger, busy }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; label: string; onPress: () => void; danger?: boolean; busy?: boolean }) {
  const color = danger ? theme.colors.danger : theme.colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!busy, busy: !!busy }} disabled={busy} onPress={onPress} style={({ pressed }) => [rowStyles.row, (pressed || busy) && styles.pressed]}>
      {busy ? <ActivityIndicator color={color} /> : <MaterialCommunityIcons name={icon} size={theme.size.icon} color={color} />}
      <Text variant="body16Medium" color={color} style={rowStyles.grow}>
        {label}
      </Text>
      {!danger && <MaterialCommunityIcons name="chevron-right" size={theme.size.icon} color={theme.colors.textMuted} />}
    </Pressable>
  );
}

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

  return (
    <CommonScreen title="Perfil y ajustes">
      <View style={styles.head}>
        <Text variant="title20">{name}</Text>
        <Text muted accessibilityLabel={phone ? `Teléfono terminado en ${phone.replace(/\D/g, '').slice(-3)}` : undefined}>{phone ? `Teléfono de contacto: ${maskPhone(phone)}` : 'Sin teléfono de contacto'}</Text>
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
      <Row icon="history" label="Historial" onPress={() => router.push('/historial')} />
      <Row icon="lifebuoy" label="Soporte" onPress={() => router.push('/soporte')} />
      <Row icon="logout" label="Cerrar sesión" onPress={confirmSignOut} />
      <Row icon="account-remove" label={deleting ? 'Eliminando…' : 'Eliminar cuenta'} onPress={confirmDelete} danger busy={deleting} />
      {deleteError && (
        <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger}>
          {deleteError}
        </Text>
      )}

      <Text variant="body14" muted style={styles.version}>
        Vyro {Constants.expoConfig?.version ?? ''}{Constants.expoConfig?.android?.versionCode ? ` (${Constants.expoConfig.android.versionCode})` : ''}
      </Text>
    </CommonScreen>
  );
}

const styles = StyleSheet.create({
  head: { gap: theme.spacing['2xs'], paddingVertical: theme.spacing.md },
  segment: { flexDirection: 'row', backgroundColor: theme.colors.surface, borderRadius: theme.radii.pill, padding: theme.spacing['2xs'], marginBottom: theme.spacing.xs },
  seg: { flex: 1, minHeight: theme.size.touchMin, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radii.pill },
  segOn: { backgroundColor: theme.colors.primary },
  pressed: { opacity: 0.8 },
  version: { textAlign: 'center', marginTop: theme.spacing.md },
});
