import { MaterialCommunityIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components';
import { TrustedContactSection } from '@/components/TrustedContactSection';
import { CommonScreen, rowStyles } from '@/components/CommonScreen';
import { maskPhone } from '@/lib/commonExtras';
import { useMyPhone, useSession } from '@/lib/auth';
import { signOut } from '@/lib/googleSignIn';
import { supabase } from '@/lib/supabase';
import { useAppMode, type AppMode } from '@/store/appMode';
import { useProfileSetup } from '@/store/profileSetup';
import { theme } from '@/theme/theme';

const MODES: { mode: AppMode; label: string }[] = [
  { mode: 'passenger', label: 'Pasajero' },
  { mode: 'driver', label: 'Conductor' },
];

function Row({ icon, label, onPress, danger }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; label: string; onPress: () => void; danger?: boolean }) {
  const color = danger ? theme.colors.danger : theme.colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [rowStyles.row, pressed && styles.pressed]}>
      <MaterialCommunityIcons name={icon} size={theme.size.icon} color={color} />
      <Text variant="body16Medium" color={color} style={rowStyles.grow}>
        {label}
      </Text>
      {!danger && <MaterialCommunityIcons name="chevron-right" size={theme.size.icon} color={theme.colors.textMuted} />}
    </Pressable>
  );
}

export default function Perfil() {
  const session = useSession();
  const phone = useMyPhone(session?.user.is_anonymous ? undefined : session?.user.id).data;
  const { mode, setMode } = useAppMode();
  const setupName = useProfileSetup((s) => s.name);
  const name = setupName || (session?.user.user_metadata?.full_name as string | undefined) || 'Pasajero';

  const pick = (m: AppMode) => {
    if (m === mode) return;
    // setMode antes de navegar: index.tsx redirige a /conductor si es conductor; ir directo a /conductor corre contra el guard.
    setMode(m);
    router.replace('/');
  };

  const confirmSignOut = () =>
    Alert.alert('Cerrar sesión', '¿Quieres salir de tu cuenta?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', style: 'destructive', onPress: () => signOut().catch(() => Alert.alert('No se pudo cerrar sesión', 'Inténtalo de nuevo.')) },
    ]);

  const [deleting, setDeleting] = useState(false);
  const deleteAccount = async () => {
    setDeleting(true);
    const { error } = await supabase.rpc('delete_my_account');
    if (error) {
      setDeleting(false);
      const msg = error.message.includes('active_ride')
        ? 'Tienes un viaje en curso o pendiente. Termínalo o cancélalo antes de eliminar tu cuenta.'
        : 'No se pudo eliminar la cuenta. Revisa tu conexión e inténtalo de nuevo.';
      Alert.alert('No se eliminó la cuenta', msg);
      return;
    }
    // La cuenta ya no existe en el servidor: signOut avisa fuera de línea y desregistra push (mejor esfuerzo), cierra la sesión y limpia los datos locales.
    await signOut().catch(() => supabase.auth.signOut({ scope: 'local' }).catch(() => {}));
    router.replace('/');
  };

  const confirmDelete = () =>
    Alert.alert(
      'Eliminar cuenta',
      'Esta acción es permanente y no se puede deshacer. Se borrarán tu nombre, teléfono, foto, contacto de confianza y, si eres conductor, tus datos y documentos, y dejarás de ser conductor del sindicato.\n\nSe conservan, sin tus datos personales, los viajes, calificaciones y alertas SOS, como registro de seguridad del sindicato.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar mi cuenta', style: 'destructive', onPress: deleteAccount },
      ],
    );

  return (
    <CommonScreen title="Perfil y ajustes">
      <View style={styles.head}>
        <Text variant="title20">{name}</Text>
        <Text muted accessibilityLabel={phone ? `Teléfono terminado en ${phone.replace(/\D/g, '').slice(-3)}` : undefined}>{session?.user.is_anonymous ? 'Cuenta de prueba' : phone ? `Teléfono de contacto: ${maskPhone(phone)}` : 'Sin teléfono de contacto'}</Text>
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

      {mode === 'passenger' && !session?.user.is_anonymous && <TrustedContactSection />}
      <Row icon="history" label="Historial" onPress={() => router.push('/historial')} />
      <Row icon="lifebuoy" label="Soporte" onPress={() => router.push('/soporte')} />
      <Row icon="logout" label="Cerrar sesión" onPress={confirmSignOut} />
      <Row icon="account-remove" label="Eliminar cuenta" onPress={deleting ? () => {} : confirmDelete} danger />

      <Text variant="body14" muted style={styles.version}>
        Vyro {Constants.expoConfig?.version ?? ''}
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
