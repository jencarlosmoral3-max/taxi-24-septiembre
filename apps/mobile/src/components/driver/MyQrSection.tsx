import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { QrView } from '@/components/QrView';
import { Text } from '@/components/Text';
import { useSession } from '@/lib/auth';
import { myQrKey, removeMyQr, uploadMyQr, useMyQr } from '@/lib/qr';
import { rideErrorMessage } from '@/lib/rideCore';
import { useSlow } from '@/lib/useSlow';
import { theme } from '@/theme/theme';

type Asset = ImagePicker.ImagePickerAsset;

// Perfil del conductor aprobado: subir, ver, cambiar y quitar el QR de cobro de su banco.
export function MyQrSection() {
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const q = useMyQr();
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string>();
  const [last, setLast] = useState<Asset>(); // la imagen elegida se conserva para reintentar sin volver a la galería
  const slow = useSlow(busy !== null);
  const qr = q.data;

  const save = async (a: Asset) => {
    if (!uid) return;
    setBusy('save');
    setError(undefined);
    try {
      const saved = await uploadMyQr(uid, a);
      setLast(undefined);
      qc.setQueryData(myQrKey(uid), saved); // lo que ya devolvió el servidor; la relectura va aparte y no bloquea
      void qc.invalidateQueries({ queryKey: myQrKey(uid) });
    } catch (e) {
      setLast(a);
      setError(rideErrorMessage(e));
      void qc.invalidateQueries({ queryKey: myQrKey(uid) }); // el servidor pudo fijar el QR aunque la respuesta no llegara
    } finally {
      setBusy(null);
    }
  };
  const choose = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: true, aspect: [1, 1] }); // recorte cuadrado: el QR entero, sin bordes
      const a = res.canceled ? undefined : res.assets[0];
      if (a?.uri) void save(a);
    } catch {
      setError('No pudimos abrir la galería. Inténtalo de nuevo.');
    }
  };
  const remove = () =>
    Alert.alert('Quitar mi QR', 'Ya no se mostrará a tus pasajeros. Podrás subir otro cuando quieras.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: async () => {
          if (!uid) return;
          setBusy('remove');
          setError(undefined);
          try {
            await removeMyQr(uid);
            qc.setQueryData(myQrKey(uid), null);
            void qc.invalidateQueries({ queryKey: myQrKey(uid) });
          } catch (e) {
            setError(rideErrorMessage(e));
            void qc.invalidateQueries({ queryKey: myQrKey(uid) });
          } finally {
            setBusy(null);
          }
        },
      },
    ]);

  return (
    <View style={styles.box}>
      <Text variant="title18" accessibilityRole="header">
        Mi QR de cobro
      </Text>
      <Text variant="body14" muted>
        Sube el QR para cobrar de tu banco. Revisa que sea el tuyo.
      </Text>
      {q.isPending && !q.isError ? <Text muted>Cargando…</Text> : null}
      {q.isError && (
        <>
          <Text variant="body14" color={theme.colors.danger}>{rideErrorMessage(q.error)}</Text>
          <Button label="Reintentar" variant="secondary" onPress={() => void q.refetch()} />
        </>
      )}
      {!!qr && <QrView path={qr.path} size={160} />}
      {!!qr && (
        <Text variant="body14" muted>
          Último cambio: {new Date(qr.updatedAt).toLocaleDateString('es-BO', { day: '2-digit', month: 'short', year: 'numeric' })}
        </Text>
      )}
      {!!error && (
        <Text variant="body14" accessibilityRole="alert" color={theme.colors.danger}>
          {error}
        </Text>
      )}
      {busy === 'save' && slow && <Text variant="body14" muted>Esto tarda más de lo normal. Revisa tu conexión.</Text>}
      {!!last && !busy && <Button label="Reintentar subida" onPress={() => void save(last)} />}
      {!q.isPending && !q.isError && (
        <>
          <View style={styles.pair}>
            <Button label={qr ? 'Cambiar' : 'Subir mi QR'} accessibilityLabel={qr ? 'Cambiar QR' : 'Subir mi QR'} variant={qr ? 'secondary' : 'primary'} loading={busy === 'save'} disabled={busy === 'remove'} onPress={() => void choose()} style={styles.half} />
            {!!qr && <Button label="Quitar" accessibilityLabel="Quitar QR" variant="secondary" loading={busy === 'remove'} disabled={busy === 'save'} onPress={remove} style={styles.half} />}
          </View>
        </>
      )}
      <Text variant="body14" muted>
        Vyro no procesa ni confirma pagos: el cobro es entre tú y el pasajero.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: theme.spacing.sm },
  half: { flex: 1 },
  box: { gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.card, backgroundColor: theme.colors.surface },
});
