import { useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text, TextField } from '@/components';
import { useSession } from '@/lib/auth';
import { fillMyName, NAME_MAX } from '@/lib/profileName';
import { rideErrorMessage } from '@/lib/rideCore';
import { useProfileSetup } from '@/store/profileSetup';
import { theme } from '@/theme/theme';

export default function Registro() {
  const insets = useSafeAreaInsets();
  const meta = useSession()?.user.user_metadata;
  const google = String(meta?.full_name ?? meta?.name ?? '');
  const finish = useProfileSetup((s) => s.finish);
  const [name, setName] = useState(google);
  const uid = useSession()?.user.id;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const clean = name.trim();
  const valid = clean.length >= 2;

  // Guarda en el servidor (el conductor lo lee ahí). Si falla se dice y se puede reintentar o seguir: ProfileNameSync lo completa al volver la red.
  const save = async () => {
    if (!valid || saving || !uid) return;
    setSaving(true);
    setError(undefined);
    try {
      await fillMyName(uid, clean);
      finish(clean);
    } catch (e) {
      setError(`No pudimos guardar tu nombre. ${rideErrorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.container, { paddingTop: insets.top + theme.spacing['3xl'], paddingBottom: Math.max(insets.bottom, theme.spacing.md) + theme.spacing.xl }]}
    >
      <View style={styles.body}>
        <Text variant="title24" accessibilityRole="header">¿Cómo te llamamos?</Text>
        <Text muted>Tu nombre ayuda a que el conductor te reconozca en el punto de recogida.</Text>
        <TextField
          label="Nombre"
          placeholder="Tu nombre"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoComplete="name"
          maxLength={NAME_MAX}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        {error && <Text accessibilityRole="alert" color={theme.colors.danger}>{error}</Text>}
      </View>
      <View style={styles.actions}>
        <Button label={error ? 'Reintentar' : 'Continuar'} disabled={!valid} loading={saving} onPress={save} />
        <Button label={error ? 'Continuar sin guardar' : 'Omitir'} variant="secondary" disabled={saving} onPress={() => finish(error ? clean : undefined)} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding, justifyContent: 'space-between' },
  body: { gap: theme.spacing.md },
  actions: { gap: theme.spacing.sm },
});
