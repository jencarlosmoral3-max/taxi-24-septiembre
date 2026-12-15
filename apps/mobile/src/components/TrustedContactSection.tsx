import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { rideErrorMessage } from '@/lib/rideCore';
import { useTrustedContact } from '@/lib/useTrustedContact';
import { theme } from '@/theme/theme';

import { Button } from './Button';
import { isValidBoMobile, PhoneField } from './PhoneField';
import { Text } from './Text';
import { TextField } from './TextField';

const INVALID = 'Ingresa un celular válido: 8 dígitos que empiecen con 6 o 7.';

// Seccion de perfil: agregar, editar y quitar el contacto de confianza del pasajero.
export function TrustedContactSection() {
  const { contact, loading, error, refetch, fetching, save: saveContact, clear: clearContact } = useTrustedContact();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [digits, setDigits] = useState('');
  const form = editing || !contact;
  const valid = name.trim().length >= 2 && isValidBoMobile(digits);

  const edit = () => {
    setName(contact?.name ?? '');
    setDigits(contact?.phone ?? '');
    setEditing(true);
  };
  const remove = () =>
    Alert.alert('Quitar contacto', `¿Quitar a ${contact?.name} como contacto de confianza?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: () =>
          clearContact.mutate(undefined, {
            onSuccess: () => {
              setName('');
              setDigits('');
              setEditing(false);
            },
          }),
      },
    ]);
  const save = () => saveContact.mutate({ name: name.trim(), phone: digits }, { onSuccess: () => setEditing(false) });
  const failed = saveContact.error ?? clearContact.error;

  return (
    <View style={styles.card}>
      <Text variant="title18" accessibilityRole="header">
        Contacto de confianza
      </Text>
      <Text variant="body14" muted>
        Si usas SOS, te ayudamos a avisarle por WhatsApp.
      </Text>
      {loading ? null : error ? (
        <>
          <Text variant="body14" accessibilityRole="alert">
            No pudimos cargar tu contacto de confianza.
          </Text>
          <Button label="Reintentar" variant="secondary" loading={fetching} onPress={() => refetch()} />
        </>
      ) : form ? (
        <>
          <TextField label="Nombre" value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" autoComplete="name" placeholder="Ej.: Mamá" />
          <PhoneField value={digits} onChange={setDigits} label="Celular" error={digits.length === 8 && !isValidBoMobile(digits) ? INVALID : undefined} />
          <Button label="Guardar contacto" loading={saveContact.isPending} disabled={!valid} onPress={save} />
          {contact && <Button label="Cancelar" variant="secondary" onPress={() => setEditing(false)} />}
        </>
      ) : (
        <>
          <View accessible accessibilityLabel={`${contact.name}, celular ${contact.phone.split('').join(' ')}`}>
            <Text variant="body16Medium">{contact.name}</Text>
            <Text variant="body14" muted>
              +591 {contact.phone}
            </Text>
          </View>
          <View style={styles.pair}>
            <Button label="Editar" accessibilityLabel="Editar contacto" variant="secondary" onPress={edit} style={styles.half} />
            <Button label="Quitar" accessibilityLabel="Quitar contacto" variant="secondary" loading={clearContact.isPending} onPress={remove} style={styles.half} />
          </View>
        </>
      )}
      {failed && (
        <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger}>
          {rideErrorMessage(failed)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: theme.spacing.sm },
  half: { flex: 1 },
  card: { gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface },
});
