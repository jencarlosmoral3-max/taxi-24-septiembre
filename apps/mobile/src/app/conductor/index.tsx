import { MaterialCommunityIcons } from '@expo/vector-icons';
import { type CameraRef, Marker } from '@maplibre/maplibre-react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button, Dots, OnlineToggle, PulseDot, RoundButton, Text, Tour, type ViewRef, TripRoute, VyroCamera } from '@/components';
import { CancelNotice } from '@/components/driver/CancelNotice';
import { LocationBannerInline } from '@/components/driver/LocationBanner';
import { MapScreen } from '@/components/driver/MapScreen';
import { useSession } from '@/lib/auth';
import { useDriverDraft } from '@/store/driverDraft';
import { driverTag } from '@/lib/driverCore';
import { useDriverPhaseGuardInfo } from '@/lib/driverFlow';
import { formatMoney } from '@/lib/money';
import { distanceM, rideErrorMessage } from '@/lib/rideCore';
import { goOnline, showBatteryTipOnce, useApplicationState, useDriverLocal, useEarnings } from '@/lib/useDriver';
import { hapticSoft } from '@/lib/haptics';
import { alertDriverError } from '@/lib/unionContact';
import { theme } from '@/theme/theme';

const SANTA_CRUZ: [number, number] = [-63.1821, -17.7833];
const FOLLOW_M = 150; // la cámara solo se mueve cuando el conductor se aleja esto de donde la dejó


export default function ConductorHome() {
  const router = useRouter();
  const focused = useIsFocused();
  // Elementos que señala el tour.
  const profileRef = useRef<ViewRef>(null);
  const toggleRef = useRef<ViewRef>(null);
  const earningsRef = useRef<ViewRef>(null);
  const profileButton = (
    <View ref={profileRef} collapsable={false}>
      <RoundButton icon="account-outline" label="Perfil" onPress={() => router.push('/perfil')} />
    </View>
  );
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
  const { height } = useWindowDimensions();
  const cam = useRef<CameraRef>(null);
  const camAt = useRef<{ lat: number; lng: number } | null>(null); // última posición a la que se centró la cámara
  const userMoved = useRef(false);
  // Centra al recibir la primera posición y la sigue cuando se aleja; si el usuario movió el mapa, deja de seguirla.
  useEffect(() => {
    // Sin cámara montada (cargando o error: el mapa va sin Camera) no se marca nada: al montarse, el efecto vuelve a correr y centra.
    if (!pos || !cam.current || (camAt.current && (userMoved.current || distanceM(camAt.current, pos) < FOLLOW_M))) return;
    const first = !camAt.current;
    camAt.current = pos;
    const to = { center: [pos.lng, pos.lat] as [number, number], zoom: 15, padding: { bottom: height * 0.4 } };
    if (first) cam.current.jumpTo(to);
    else cam.current.easeTo({ ...to, duration: 600 });
  }, [pos, height, loading, rideFailed, idle]);
  const uid = useSession()?.user.id;
  const draftReady = useDriverDraft((d) => d.hydrated);
  // Android mato la app con la camara del registro abierta: se vuelve al registro para recuperar la foto.
  useEffect(() => {
    const d = useDriverDraft.getState();
    if (draftReady && uid && d.capturing && d.uid === uid) router.push('/conductor/registro');
  }, [draftReady, uid, router]);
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
        <View ref={earningsRef} collapsable={false}>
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
        </View>
        {/* Un aviso a la vez: la cancelación dura 10 s y pasa primero; luego el del GPS, que no se va hasta resolverse. */}
        {cancelNotice ? <CancelNotice /> : <LocationBannerInline />}
      </>
    );
    footer = (
      <>
        <View ref={toggleRef} collapsable={false}>
          <OnlineToggle online={online} onToggle={toggle} disabled={going} />
        </View>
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
    <>
      <MapScreen
        center={SANTA_CRUZ}
        zoom={14}
        camera={<VyroCamera ref={cam} initialViewState={{ center: pos ? [pos.lng, pos.lat] : SANTA_CRUZ, zoom: pos ? 15 : 14, padding: { bottom: height * 0.4 } }} />}
        onUserMove={() => (userMoved.current = true)}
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
      {/* Con "idle" no hay pedido ni viaje: si entra uno o se pone en línea, se cierra. */}
      <Tour
        id="driver-home"
        active={focused && application === 'approved' && !online}
        steps={[
          { target: toggleRef, title: 'Ponte en línea', text: 'Actívalo cuando quieras recibir pedidos.' },
          { target: earningsRef, title: 'Tus ganancias de hoy', text: 'Tócalas para ver el detalle de tus viajes.' },
          {
            title: 'Así llega un pedido',
            text: 'Ves el recorrido y el monto. Aceptas o pides un poco más antes de que se acabe el tiempo.',
            example: (
              <View style={styles.example}>
                <Text variant="body14Medium" muted>Ejemplo</Text>
                <Text variant="amount32">{formatMoney(1500)}</Text>
                <TripRoute origin="Plaza 24 de Septiembre" destination="Ventura Mall" />
              </View>
            ),
          },
          { target: profileRef, title: 'Tu perfil', text: 'Tu QR de cobro y tu historial de viajes.' },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  earnings: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, minHeight: theme.size.touchMin },
  flex: { flex: 1 },
  example: { gap: theme.spacing.xs, padding: theme.spacing.sm, borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2 },
  pressed: { opacity: 0.8 },
  hint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.xs },
});
