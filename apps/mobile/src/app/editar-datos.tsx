// Corregir nombre y celular desde Perfil.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, StyleSheet } from 'react-native';

import { Button, isValidBoMobile, PhoneField, Text, TextField } from '@/components';
import { CommonScreen } from '@/components/CommonScreen';
import { useMyPhone, useSession } from '@/lib/auth';
import { myNameKey, NAME_MAX, updateMyName, useMyName } from '@/lib/profileName';
import { lockedFields, profileChanges } from '@/lib/profileNameCore';
import { profileSaveMessage, rideErrorMessage } from '@/lib/rideCore';
import { supabase } from '@/lib/supabase';
import { unionWhatsAppUrl } from '@/lib/unionContact';
import { useApplicationState } from '@/lib/useDriver';
import { useDriverDraft } from '@/store/driverDraft';
import { useProfileSetup } from '@/store/profileSetup';
import { theme } from '@/theme/theme';

export default function EditarDatos() {
  const uid = useSession()?.user.id;
  const name = useMyName(uid);
  const phone = useMyPhone(uid);
  const driver = useApplicationState();
  // Sin los tres datos no se muestra el formulario: no se sabe qué cambió ni qué está bloqueado.
  if (uid && name.data !== undefined && phone.data !== undefined && driver.state) {
    return <Form uid={uid} savedName={name.data} savedPhone={(phone.data ?? '').replace(/^\+?591/, '')} locked={lockedFields(driver.state)} />;
  }
  const failed = name.isError || phone.isError || driver.isError;
  return (
    <CommonScreen title="Tus datos">
      {failed ? (
        <>
          <Text muted accessibilityRole="alert">No pudimos cargar tus datos. Revisa tu conexión.</Text>
          <Button
            label="Reintentar"
            onPress={() => {
              void name.refetch();
              void phone.refetch();
              void driver.refetch();
            }}
          />
        </>
      ) : (
        <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Cargando tus datos" />
      )}
    </CommonScreen>
  );
}

type FormProps = { uid: string; savedName: string; savedPhone: string; locked: { name: boolean; phone: boolean } };

function Form({ uid, savedName, savedPhone, locked }: FormProps) {
  const router = useRouter();
  const qc = useQueryClient();
  // null = sin tocar: se muestra lo del servidor, así un dato viejo en caché no termina pisando al nuevo.
  const [nameDraft, setName] = useState<string | null>(null);
  const [digitsDraft, setDigits] = useState<string | null>(null);
  const name = nameDraft ?? savedName;
  const digits = digitsDraft ?? savedPhone;
  const [error, setError] = useState<{ field: 'name' | 'phone'; text: string } | null>(null);
  const changes = profileChanges({ name: savedName, phone: savedPhone }, { name, phone: digits }, locked);
  const nameOk = changes.name === undefined || changes.name.length >= 2;
  const phoneOk = changes.phone === undefined || isValidBoMobile(changes.phone);
  const valid = Object.keys(changes).length > 0 && nameOk && phoneOk;

  const save = useMutation({
    mutationFn: async () => {
      // El celular primero: es el que el servidor puede rechazar, y así no queda un guardado a medias.
      if (changes.phone !== undefined) {
        const { error: e } = await supabase.rpc('set_my_phone', { p_phone: `591${changes.phone}` });
        if (e) throw { field: 'phone', text: profileSaveMessage(e) };
        await qc.invalidateQueries({ queryKey: ['my-phone', uid] });
      }
      if (changes.name !== undefined) {
        try {
          await updateMyName(uid, changes.name);
        } catch (e) {
          throw { field: 'name', text: `No pudimos guardar tu nombre. ${profileSaveMessage(e)}` };
        }
        qc.setQueryData(myNameKey(uid), changes.name);
        useProfileSetup.getState().finish(changes.name, uid);
        // El borrador del registro de conductor guarda su propia copia y la enviaría al servidor. Sin `save`: no alarga su caducidad.
        const draft = useDriverDraft.getState();
        if (draft.uid === uid && draft.form) useDriverDraft.setState({ form: { ...draft.form, name: changes.name } });
      }
    },
    onError: (e: { field: 'name' | 'phone'; text: string }) => setError(e),
  });

  const submit = () => {
    if (!valid || save.isPending) return;
    setError(null);
    save.mutate(undefined, { onSuccess: () => router.back() }); // aquí y no en las opciones: no corre si ya salió de la pantalla
  };

  const url = unionWhatsAppUrl(`Hola, necesito corregir ${locked.phone ? 'mi nombre o mi celular' : 'mi nombre'} en Vyro.`);
  const allLocked = locked.name && locked.phone;

  return (
    // La ventana no se redimensiona con el teclado: sin esto tapa el botón fijo.
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <CommonScreen
        title="Tus datos"
        footer={allLocked ? undefined : <Button label="Guardar cambios" disabled={!valid} loading={save.isPending} onPress={submit} />}
      >
        <TextField
          label="Nombre"
          value={name}
          onChangeText={(t) => {
            setName(t);
            setError(null);
          }}
          editable={!locked.name && !save.isPending}
          autoCapitalize="words"
          autoComplete="name"
          maxLength={NAME_MAX}
          error={error?.field === 'name' ? error.text : !nameOk ? 'Escribe al menos 2 letras.' : undefined}
        />
        {locked.phone ? (
          <TextField label="Número de celular" value={savedPhone ? `+591 ${savedPhone}` : ''} editable={false} />
        ) : (
          <PhoneField
            value={digits}
            onChange={(d) => {
              setDigits(d);
              setError(null);
            }}
            error={error?.field === 'phone' ? error.text : !phoneOk && digits.length === 8 ? rideErrorMessage({ code: 'P0001', message: 'invalid_phone' }) : undefined}
            onSubmit={submit}
          />
        )}
        {locked.name && (
          <>
            <Text variant="body14" muted>
              {locked.phone
                ? 'El sindicato verificó estos datos al aprobarte. Para cambiarlos, escríbeles.'
                : 'El sindicato está revisando tu nombre. Para cambiarlo, escríbeles.'}
            </Text>
            {!!url && (
              <Button label="Escribir al sindicato" variant="secondary" onPress={() => Linking.openURL(url).catch(() => Alert.alert('No pudimos abrirlo', 'Inténtalo de nuevo.'))} />
            )}
          </>
        )}
      </CommonScreen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: theme.colors.bg } });
