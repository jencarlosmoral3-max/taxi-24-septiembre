import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Button, OnlineToggle, Text } from '@/components';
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
import { alertDriverError } from '@/lib/unionContact';
import { theme } from '@/theme/theme';

const SANTA_CRUZ: [number, number] = [-63.1821, -17.7833];

export default function ConductorHome() {
  const { ok: idle, loading, rideFailed, rideError, refetchRide, rideFetching, connectionLost } = useDriverPhaseGuardInfo(['idle']);
  const q = useApplicationState();
  const application = q.state;
  const profile = q.data ?? null;
  const online = useDriverLocal((s) => s.online);
  const earnings = useEarnings();
  const today = earnings.summary?.today ?? { cents: 0, trips: 0 };
  const [going, setGoing] = useState(false);
  const uid = useSession()?.user.id;
  const draftReady = useDriverDraft((d) => d.hydrated);
  // Android mato la app con la camara del registro abierta: se vuelve al registro para recuperar la foto.
  useEffect(() => {
    const d = useDriverDraft.getState();
    if (draftReady && uid && d.capturing && d.uid === uid) router.replace('/conductor/registro');
  }, [draftReady, uid]);
  if (!idle) return null;

  if (loading || rideFailed) {
    return (
      <MapScreen center={SANTA_CRUZ} zoom={14} top={<Button label="Perfil" variant="secondary" onPress={() => router.push('/perfil')} />}>
        {loading ? (
          <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Cargando tu viaje" />
        ) : (
          <>
            <Text variant="title18">No pudimos cargar tus datos de conductor</Text>
            <Text muted>{rideErrorMessage(rideError)}</Text>
            <Button label="Reintentar" onPress={refetchRide} loading={rideFetching} />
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
    } catch (e) {
      alertDriverError('No pudimos ponerte en línea', e);
    } finally {
      setGoing(false);
    }
  };

  return (
    <MapScreen
      center={SANTA_CRUZ}
      zoom={14}
      top={<Button label="Perfil" variant="secondary" onPress={() => router.push('/perfil')} />}
    >
      {q.isPending && <ActivityIndicator color={theme.colors.primary} />}
      {q.isError && (
        <>
          <Text variant="title18">No pudimos cargar tu cuenta de conductor</Text>
          <Text muted>{rideErrorMessage(q.error)}</Text>
          <Button label="Reintentar" onPress={() => q.refetch()} loading={q.isFetching} />
        </>
      )}
      {application === 'none' && (
        <>
          <Text variant="title18">Regístrate como conductor del sindicato</Text>
          <Text muted>Para recibir pedidos, el sindicato debe aprobar tus datos y tu vehículo.</Text>
          <Button label="Registrarme" onPress={() => router.push('/conductor/registro')} />
        </>
      )}
      {application === 'pending' && (
        <>
          <Text variant="title18">Tu solicitud está en revisión</Text>
          {!!profile && <Text variant="body16Medium">{driverTag(profile)}</Text>}
          <Text muted>Cuando el sindicato la apruebe podrás ponerte en línea.</Text>
          <Button label="Ver estado" onPress={() => router.push('/conductor/pendiente')} />
        </>
      )}
      {application === 'rejected' && (
        <>
          <Text variant="title18">Tu solicitud fue rechazada</Text>
          <Text muted>Revisa el motivo, corrige tus datos y vuelve a enviarla.</Text>
          <Button label="Ver motivo y corregir" onPress={() => router.push('/conductor/pendiente')} />
        </>
      )}
      {application === 'suspended' && (
        <>
          <Text variant="title18">Tu cuenta está suspendida</Text>
          <Text muted>No puedes recibir pedidos por ahora. Escribe al sindicato para saber el motivo.</Text>
          <Button label="Ver estado" onPress={() => router.push('/conductor/pendiente')} />
        </>
      )}
      {application === 'approved' && (
        <>
          {!!profile && <Text variant="body14Medium" muted>{driverTag(profile)}</Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Ganancias de hoy: ${formatMoney(today.cents)}, ${today.trips} viajes. Ver ganancias`}
            onPress={() => router.push('/conductor/ganancias')}
            style={({ pressed }) => [styles.earnings, pressed && styles.pressed]}
          >
            <View style={styles.flex}>
              <Text variant="body14" muted>
                Hoy
              </Text>
              <Text variant="amount32">{formatMoney(today.cents)}</Text>
            </View>
            <Text variant="body16Medium" muted>
              {today.trips} {today.trips === 1 ? 'viaje' : 'viajes'}
            </Text>
            <MaterialCommunityIcons name="chevron-right" size={theme.size.icon} color={theme.colors.textMuted} />
          </Pressable>
          <LocationBannerInline />
          <CancelNotice />
          <OnlineToggle online={online} onToggle={toggle} disabled={going} />
          <Text muted accessibilityLiveRegion="polite" style={styles.hint}>
            {online ? (connectionLost ? 'Sin conexión: no recibirás pedidos hasta que vuelva la señal.' : 'Buscando pedidos cerca de ti…') : 'Ponte en línea para recibir pedidos.'}
          </Text>
        </>
      )}
    </MapScreen>
  );
}

const styles = StyleSheet.create({
  earnings: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.size.ctaHeight,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.input,
    backgroundColor: theme.colors.surface2,
  },
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  hint: { textAlign: 'center' },
});
