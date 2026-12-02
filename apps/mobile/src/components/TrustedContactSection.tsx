import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTrustedContact } from '@/store/trustedContact';
import { theme } from '@/theme/theme';

import { Button } from './Button';
import { isValidBoMobile, PhoneField } from './PhoneField';
import { Text } from './Text';
import { TextField } from './TextField';

const INVALID = 'Ingresa un celular válido: 8 dígitos que empiecen con 6 o 7.';

// Seccion de perfil: agregar, editar y quitar el contacto de confianza del pasajero.
export function TrustedContactSection() {
  const { contact, setContact, clear } = useTrustedContact();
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
  const remove = () => {
    clear();
    setName('');
    setDigits('');
    setEditing(false);
  };
  const save = () => {
    setContact({ name: name.trim(), phone: digits });
    setEditing(false);
  };

  return (
    <View style={styles.card}>
      <Text variant="title18" accessibilityRole="header">
        Contacto de confianza
      </Text>
      <Text variant="body14" muted>
        Si usas SOS, te ayudamos a avisarle por WhatsApp.
      </Text>
      {form ? (
        <>
          <TextField label="Nombre" value={name} onChangeText={setName} maxLength={40} autoComplete="name" placeholder="Ej.: Mamá" />
          <PhoneField value={digits} onChange={setDigits} label="Celular" error={digits.length === 8 && !isValidBoMobile(digits) ? INVALID : undefined} />
          <Button label="Guardar contacto" disabled={!valid} onPress={save} />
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
          <Button label="Editar contacto" variant="secondary" onPress={edit} />
          <Button label="Quitar contacto" variant="secondary" onPress={remove} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface },
});
