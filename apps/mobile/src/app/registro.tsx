import { useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text, TextField } from '@/components';
import { useSession } from '@/lib/auth';
import { useProfileSetup } from '@/store/profileSetup';
import { theme } from '@/theme/theme';

export default function Registro() {
  const insets = useSafeAreaInsets();
  const meta = useSession()?.user.user_metadata;
  const google = String(meta?.full_name ?? meta?.name ?? '');
  const finish = useProfileSetup((s) => s.finish);
  const [name, setName] = useState(google);
  const clean = name.trim();
  const valid = clean.length >= 2;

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
          maxLength={60}
          returnKeyType="done"
          onSubmitEditing={() => valid && finish(clean)}
        />
      </View>
      <View style={styles.actions}>
        <Button label="Continuar" disabled={!valid} onPress={() => finish(clean)} />
        <Button label="Omitir" variant="secondary" onPress={() => finish()} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding, justifyContent: 'space-between' },
  body: { gap: theme.spacing.md },
  actions: { gap: theme.spacing.sm },
});
