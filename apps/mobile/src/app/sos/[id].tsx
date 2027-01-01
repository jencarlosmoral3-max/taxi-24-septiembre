import { Marker } from '@maplibre/maplibre-react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, Text, TripRoute, VyroCamera, VyroMap } from '@/components';
import { CommonScreen, Field, Group } from '@/components/CommonScreen';
import { useIsAdmin } from '@/lib/auth';
import { useResolveSos, useSosAlert, useSosContact, useSosRide } from '@/lib/adminSos';
import { formatDateTime } from '@/lib/commonExtras';
import { openUrl } from '@/lib/driverFlow';
import { isUuid } from '@/lib/pushCore';
import { rideErrorMessage } from '@/lib/rideCore';
import { useTripDriver } from '@/lib/useRide';
import { theme } from '@/theme/theme';

// Quien no es admin vuelve al inicio sin pedir datos (y el servidor igual los negaría con require_admin).
export default function SosScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!useIsAdmin()) return <Redirect href="/" />;
  return <SosDetail id={id ?? ''} />;
}

function SosDetail({ id }: { id: string }) {
  const alert = useSosAlert(id);
  const a = alert.data;
  const contact = useSosContact(id, !!a);
  const ride = useSosRide(a?.ride_id);
  const driverQ = useTripDriver(ride.data?.driverId, ride.data?.vehicleId);
  const driver = driverQ.data;
  const resolve = useResolveSos(id);

  if (!isUuid(id) || (alert.isSuccess && !a)) {
    return (
      <CommonScreen title="Alerta SOS">
        <Text muted>No encontramos esta alerta. Puede ser muy antigua: revisa el panel del sindicato.</Text>
      </CommonScreen>
    );
  }
  if (!a) {
    return (
      <CommonScreen title="Alerta SOS">
        {alert.isError ? (
          <>
            <Text accessibilityRole="alert">{rideErrorMessage(alert.error)}</Text>
            <Button label="Reintentar" onPress={() => void alert.refetch()} />
          </>
        ) : (
          <Text muted accessibilityLiveRegion="polite">Cargando alerta…</Text>
        )}
      </CommonScreen>
    );
  }

  const pos = a.lat != null && a.lng != null ? ([a.lng, a.lat] as [number, number]) : null;
  const call = (phone: string) => openUrl(`tel:+${phone.replace(/\D/g, '')}`);
  // Vehículo y placa: cargando, error con Reintentar o dato (sin conductor asignado queda '—').
  const rideFailed = ride.isError && !ride.data; // una relectura fallida con datos ya cargados no tapa el dato
  const vehicleErr = rideFailed || (driverQ.isError && !driver);
  const vehicleLoading = !vehicleErr && (ride.isPending || (!!ride.data?.driverId && driverQ.isPending));
  const vehicle = driver ? [driver.brand, driver.model, driver.color].filter(Boolean).join(' ') || '—' : '—';
  const c = contact.data;
  return (
    <CommonScreen
      title="Alerta SOS"
      footer={
        !a.handled_at ? (
          <>
            {resolve.isError && <Text accessibilityRole="alert" color={theme.colors.danger}>{rideErrorMessage(resolve.error)}</Text>}
            <Button label="Marcar atendida" variant="success" loading={resolve.isPending} onPress={() => resolve.mutate()} />
          </>
        ) : undefined
      }
    >
      <View style={styles.status}>
        <Text variant="title20" accessibilityLiveRegion="polite" color={a.handled_at ? theme.colors.success : theme.colors.danger}>
          {a.handled_at ? `Atendida · ${formatDateTime(a.handled_at)}` : 'Sin atender'}
        </Text>
        <Field label="Quién pidió ayuda" value={a.reporter_name ?? '—'} big />
        <Text variant="body14" muted>{formatDateTime(a.created_at)}</Text>
      </View>
      {pos ? (
        <View style={styles.map} accessible accessibilityLabel="Mapa con la ubicación de quien pidió ayuda">
          <VyroMap>
            <VyroCamera initialViewState={{ center: pos, zoom: 15 }} />
            <Marker lngLat={pos}><View style={styles.pin} /></Marker>
          </VyroMap>
        </View>
      ) : (
        <Text muted>Esta alerta no trae ubicación.</Text>
      )}
      <Text variant="title18" accessibilityRole="header">Viaje</Text>
      <Group>
        <View style={styles.block}>
        {a.ride_id ? (
          <>
            <TripRoute origin={a.origin_text ?? '—'} destination={a.destination_text ?? '—'} lines={3} />
            <Field label="Pasajero" value={a.passenger_name ?? '—'} />
            <Field label="Conductor" value={a.driver_name ?? '—'} />
            {vehicleErr ? (
              <>
                <Text accessibilityRole="alert">{rideErrorMessage(rideFailed ? ride.error : driverQ.error)}</Text>
                <Button label="Reintentar" variant="secondary" onPress={() => void (rideFailed ? ride.refetch() : driverQ.refetch())} />
              </>
            ) : vehicleLoading ? (
              <Text muted accessibilityLiveRegion="polite">Cargando vehículo…</Text>
            ) : (
              <>
                <Field label="Vehículo" value={vehicle} />
                <Field label="Placa" value={driver?.plate ?? '—'} />
              </>
            )}
          </>
        ) : (
          <Text muted>Sin viaje asociado.</Text>
        )}
      </View>
      </Group>
      <Text variant="title18" accessibilityRole="header">Contacto de confianza</Text>
      <Group>
        <View style={styles.block}>
        {contact.isPending && <Text muted>Cargando contacto…</Text>}
        {contact.isError && (
          <>
            <Text accessibilityRole="alert">{rideErrorMessage(contact.error)}</Text>
            <Button label="Reintentar" variant="secondary" onPress={() => void contact.refetch()} />
          </>
        )}
        {contact.isSuccess && !c && <Text muted>El usuario no registró un contacto de confianza.</Text>}
        {c && (
          <>
            <Text>{c.name}</Text>
            <Button label="Llamar" variant="secondary" accessibilityLabel={`Llamar a ${c.name}`} onPress={() => call(c.phone)} />
          </>
        )}
      </View>
      </Group>
    </CommonScreen>
  );
}

const styles = StyleSheet.create({
  status: { gap: theme.spacing['2xs'] },
  block: { gap: theme.spacing.sm, padding: theme.spacing.md },
  map: { height: 240, borderRadius: theme.radii.card, overflow: 'hidden' },
  pin: { width: theme.size.icon, height: theme.size.icon, borderRadius: theme.radii.pill, borderWidth: 3, borderColor: theme.colors.text, backgroundColor: theme.colors.danger },
});
