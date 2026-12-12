import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Marker } from '@maplibre/maplibre-react-native';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Button, Dots, OnlineToggle, PulseDot, RoundButton, Text } from '@/components';
import { CancelNotice } from '@/components/driver/CancelNotice';
import { LocationBannerInline } from '@/components/driver/LocationBanner';
import { MapScreen } from '@/components/driver/MapScreen';
import { useSession } from '@/lib/auth';
import { useDriverDraft } from '@/store/driverDraft';
import { driverTag } from '@/lib/driverCore';
import { useDriverPhaseGuardInfo } from '@/lib/driverFlow';
import { formatMoney } from '@/lib/money';
import { rideErrorMessage } from '@/lib/rideCore';
import { goOnline, showBatteryTipOnce, useApplicationState, useDriverLocal, useEarnings } from '@/lib/useDriver';
import { hapticSoft } from '@/lib/haptics';
import { alertDriverError } from '@/lib/unionContact';
import { theme } from '@/theme/theme';

const SANTA_CRUZ: [number, number] = [-63.1821, -17.7833];

const profileButton = <RoundButton icon="account-outline" label="Perfil" onPress={() => router.push('/perfil')} />;

export default function ConductorHome() {
  const { ok: idle, loading, rideFailed, rideError, refetchRide, rideFetching, connectionLost } = useDriverPhaseGuardInfo(['idle']);
  const q = useApplicationState();
  const application = q.state;
  const profile = q.data ?? null;
  const online = useDriverLocal((s) => s.online);
  const pos = useDriverLocal((s) => s.pos);
  const cancelNotice = useDriverLocal((s) => s.cancelNoticeAt !== null);
  const earnings = useEarnings();
  const today = earnings.summary?.today ?? { cents: 0, trips: 0 };
  const trips = `${today.trips} ${today.trips === 1 ? 'viaje' : 'viajes'}`;
  const [going, setGoing] = useState(false);
  const uid = useSession()?.user.id;
  const draftReady = useDriverDraft((d) => d.hydrated);
  // Android mato la app con la camara del registro abierta: se vuelve al registro para recuperar la foto.
  useEffect(() => {
    const d = useDriverDraft.getState();
    if (draftReady && uid && d.capturing && d.uid === uid) router.push('/conductor/registro');
  }, [draftReady, uid]);
  if (!idle) return null;

  if (loading || rideFailed) {
    return (
      <MapScreen center={SANTA_CRUZ} zoom={14} top={profileButton} footer={loading ? null : <Button label="Reintentar" onPress={refetchRide} loading={rideFetching} />}>
        {loading ? (
          <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Cargando tu viaje" />
        ) : (
          <>
            <Text variant="title18">No pudimos cargar tus datos de conductor</Text>
            <Text muted>{rideErrorMessage(rideError)}</Text>
          </>
        )}
      </MapScreen>
    );
  }

  const toggle = async (on: boolean) => {
    if (!on) {
      useDriverLocal.getState().setOnline(false);
      void showBatteryTipOnce();
      return;
    }
    setGoing(true);
    try {
      await goOnline();
      hapticSoft();
    } catch (e) {
      alertDriverError('No pudimos ponerte en línea', e);
    } finally {
      setGoing(false);
    }
  };

  // Cada estado de la cuenta pone su acción principal fija abajo de la hoja.
  const go = (label: string, href: '/conductor/registro' | '/conductor/pendiente') => <Button label={label} onPress={() => router.push(href)} />;
  let body: React.ReactNode = null;
  let footer: React.ReactNode = null;
  if (q.isPending) body = <ActivityIndicator color={theme.colors.primary} />;
  else if (q.isError && !application) {
    // con datos viejos y un refetch fallido se sigue mostrando la cuenta
    body = (
      <>
        <Text variant="title18">No pudimos cargar tu cuenta de conductor</Text>
        <Text muted>{rideErrorMessage(q.error)}</Text>
      </>
    );
    footer = <Button label="Reintentar" onPress={() => q.refetch()} loading={q.isFetching} />;
  } else if (application === 'none') {
    body = (
      <>
        <Text variant="title18">Regístrate como conductor del sindicato</Text>
        <Text muted>Para recibir pedidos, el sindicato debe aprobar tus datos y tu vehículo.</Text>
      </>
    );
    footer = go('Registrarme', '/conductor/registro');
  } else if (application === 'pending') {
    body = (
      <>
        <Text variant="title18">Tu solicitud está en revisión</Text>
        {!!profile && <Text variant="body16Medium">{driverTag(profile)}</Text>}
        <Text muted>Cuando el sindicato la apruebe podrás ponerte en línea.</Text>
      </>
    );
    footer = go('Ver estado', '/conductor/pendiente');
  } else if (application === 'rejected') {
    body = (
      <>
        <Text variant="title18">Tu solicitud fue rechazada</Text>
        <Text muted>Revisa el motivo, corrige tus datos y vuelve a enviarla.</Text>
      </>
    );
    footer = go('Ver motivo y corregir', '/conductor/pendiente');
  } else if (application === 'suspended') {
    body = (
      <>
        <Text variant="title18">Tu cuenta está suspendida</Text>
        <Text muted>No puedes recibir pedidos por ahora. Escribe al sindicato para saber el motivo.</Text>
      </>
    );
    footer = go('Ver estado', '/conductor/pendiente');
  } else if (application === 'approved') {
    body = (
      <>
        {!!profile && <Text variant="body14" muted>{driverTag(profile)}</Text>}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ganancias de hoy: ${formatMoney(today.cents)}, ${trips}. Ver ganancias`}
          onPress={() => router.push('/conductor/ganancias')}
          style={({ pressed }) => [styles.earnings, pressed && styles.pressed]}
        >
          <View style={styles.flex}>
            <Text variant="body14" muted>Hoy</Text>
            <Text variant="amount40">{formatMoney(today.cents)}</Text>
          </View>
          <Text variant="body16" muted>{trips}</Text>
          <MaterialCommunityIcons name="chevron-right" size={theme.size.icon} color={theme.colors.textMuted} />
        </Pressable>
        {/* Un aviso a la vez: la cancelación dura 10 s y pasa primero; luego el del GPS, que no se va hasta resolverse. */}
        {cancelNotice ? <CancelNotice /> : <LocationBannerInline />}
      </>
    );
    footer = (
      <>
        <OnlineToggle online={online} onToggle={toggle} disabled={going} />
        <View style={styles.hint} accessibilityLiveRegion="polite">
          <Text muted>
            {online ? (connectionLost ? 'Sin conexión: no recibirás pedidos hasta que vuelva la señal.' : 'Buscando pedidos') : 'Ponte en línea para recibir pedidos.'}
          </Text>
          {online && !connectionLost && <Dots />}
        </View>
      </>
    );
  }

  return (
    <MapScreen
      center={pos ? [pos.lng, pos.lat] : SANTA_CRUZ}
      zoom={14}
      top={profileButton}
      footer={footer}
      sheetKey={`${application}`}
      mapChildren={
        application === 'approved' && online && pos ? (
          <Marker lngLat={[pos.lng, pos.lat]}>
            <PulseDot color={theme.colors.success} />
          </Marker>
        ) : null
      }
    >
      {body}
    </MapScreen>
  );
}

const styles = StyleSheet.create({
  earnings: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, minHeight: theme.size.touchMin },
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  hint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.xs },
});
