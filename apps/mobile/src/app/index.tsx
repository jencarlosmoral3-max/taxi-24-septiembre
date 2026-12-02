import { Camera, type CameraRef, Marker, type LngLat } from '@maplibre/maplibre-react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Link, Redirect, router, useFocusEffect, useIsFocused } from 'expo-router';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text, VyroMap } from '@/components';
import { geoReverseTimed } from '@/lib/geo';
import { distanceM } from '@/lib/rideCore';
import { routeFor } from '@/lib/rideUi';
import { useActiveRide } from '@/lib/useRide';
import { useOnboarding } from '@/store/onboarding';
import { useTripDraft } from '@/store/tripDraft';
import { useAppMode } from '@/store/appMode';
import { theme } from '@/theme/theme';

const SANTA_CRUZ: LngLat = [-63.1821, -17.7833];

type Perm = 'loading' | 'ask' | 'granted' | 'denied';

export default function Index() {
  const mode = useAppMode((s) => s.mode);
  if (mode === 'driver') return <Redirect href="/conductor" />;
  return <PassengerHome />;
}

function PassengerHome() {
  const insets = useSafeAreaInsets();
  // Reanudar: al abrir la app (o volver al inicio) con un viaje abierto, ir a la pantalla de su estado.
  const { status } = useActiveRide();
  useFocusEffect(
    useCallback(() => {
      const to = routeFor(status);
      if (to) router.push(to);
    }, [status]),
  );
  const focused = useIsFocused(); // el home sigue montado bajo tarifa/viaje: sin GPS ni geocodificacion fuera de foco
  const camera = useRef<CameraRef>(null);
  const centered = useRef(false);
  const moved = useRef(false); // el usuario ya movio el mapa: los fixes siguientes no mueven camara ni punto
  const [perm, setPerm] = useState<Perm>('loading');
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [fix, setFix] = useState<LngLat | null>(null);
  const [servicesOff, setServicesOff] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [mapError, setMapError] = useState(false);
  const [mapKey, setMapKey] = useState(0);
  const [pickup, setPickup] = useState<LngLat | null>(null); // punto de recogida confirmado (fix, pin movido o confirmado)
  const destination = useTripDraft((s) => s.destination);
  const origin = useTripDraft((s) => s.origin);
  const setOrigin = useTripDraft((s) => s.setOrigin);
  const lastCenter = useRef<LngLat | null>(null);
  const pickupRef = useRef<LngLat | null>(null);
  const goAfterConfirm = useRef(false);
  const near = (a: LngLat, b: { lat: number; lng: number }) => distanceM({ lat: a[1], lng: a[0] }, b) < 25; // ruido del GPS

  const apply = useCallback((p: Location.LocationPermissionResponse) => {
    setCanAskAgain(p.canAskAgain);
    setPerm(p.granted ? 'granted' : p.canAskAgain && p.status === 'undetermined' && !useOnboarding.getState().locationAsked ? 'ask' : 'denied');
  }, []);

  // Al volver de Ajustes se relee el permiso; nunca se pide aqui.
  const check = useCallback(() => {
    Location.hasServicesEnabledAsync().then((on) => setServicesOff(!on), () => {});
    return Location.getForegroundPermissionsAsync().then(apply, () => setPerm('denied'));
  }, [apply]);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [check]);

  // Al volver al inicio sin origen en el borrador (viaje terminado o cancelado) se parte de cero con el fix actual.
  useEffect(() => {
    if (focused && !useTripDraft.getState().origin) {
      moved.current = false;
      centered.current = false;
    }
  }, [focused]);

  useEffect(() => {
    if (perm !== 'granted' || servicesOff || !focused) return;
    let sub: Location.LocationSubscription | undefined;
    let gone = false;
    const onFix = (coords: { longitude: number; latitude: number }) => {
      const c: LngLat = [coords.longitude, coords.latitude];
      setFix(c);
      // Solo el primer fix fija el punto y centra (cuota de geocodificacion); luego manda "Centrar" o el pin.
      if (moved.current || centered.current) return;
      centered.current = true;
      setPickup(c);
      camera.current?.jumpTo({ center: c, zoom: 16 });
    };
    // Centro instantaneo con la ultima posicion conocida (<2 min, <100 m); el watch afina el dato del punto azul.
    Location.getLastKnownPositionAsync({ maxAge: 120_000, requiredAccuracy: 100 }).then((l) => !gone && l && onFix(l.coords), () => {});
    Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 10 }, ({ coords }) => onFix(coords)).then(
      (s) => (gone ? s.remove() : (sub = s)),
      () => setServicesOff(true),
    );
    return () => {
      gone = true;
      sub?.remove();
    };
  }, [perm, servicesOff, focused]);

  // Direccion del punto de recogida: debounce de 800 ms (cuota del servicio geo); sin respuesta en 4 s queda "Punto en el mapa".
  const hasOrigin = !!origin;
  const resolving = !!pickup && !hasOrigin;
  useEffect(() => {
    if (!pickup || !focused) return;
    const [lng, lat] = pickup;
    pickupRef.current = pickup;
    const cur = useTripDraft.getState().origin;
    if (cur && near(pickup, cur)) return; // ya resuelto para este punto (p. ej. al volver de tarifa)
    setOrigin(null);
    let live = true;
    const t = setTimeout(async () => {
      let name = 'Punto en el mapa';
      let address = '';
      try {
        const r = await geoReverseTimed(lat, lng);
        name = r.name || r.address || name;
        address = r.address;
      } catch {
        // Sin nombre: se usa el texto generico.
      }
      if (!live) return;
      setOrigin({ name, address, lat, lng });
    }, 800);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [pickup?.[0], pickup?.[1], hasOrigin, focused, setOrigin]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tras confirmar el punto sin GPS, con destino ya elegido se sigue a tarifa cuando la direccion queda lista.
  useEffect(() => {
    if (focused && goAfterConfirm.current && origin && destination) {
      goAfterConfirm.current = false;
      router.push('/viaje/tarifa');
    }
  }, [focused, origin, destination]);

  const centerOnFix = () => {
    if (!fix) return;
    moved.current = false;
    setPickup(fix);
    camera.current?.easeTo({ center: fix, zoom: 16, duration: 500 });
  };

  const request = () => Location.requestForegroundPermissionsAsync().then(apply, () => setPerm('denied'));

  // Sin fix GPS en 8 s (emulador, interior): pasar al modo pin para no dejar al usuario sin origen.
  useEffect(() => {
    if (perm !== 'granted' || servicesOff || fix) return;
    const t = setTimeout(() => setTimedOut(true), 8000);
    return () => clearTimeout(t);
  }, [perm, servicesOff, fix]);

  const noFix = timedOut && !fix;
  const searching = perm === 'granted' && !servicesOff && !fix && !noFix;
  const pinMode = perm === 'denied' || (perm === 'granted' && (servicesOff || noFix));
  const needsConfirm = pinMode && !pickup; // nunca se usa el centro por defecto como origen sin confirmar
  if (perm === 'loading') return <View style={styles.container} />; // evita montar el mapa y desmontarlo si sale la explicacion
  if (perm === 'ask') {
    return (
      <LocationPrePrompt
        onAllow={request}
        onSkip={() => {
          useOnboarding.getState().markLocationAsked();
          setPerm('denied');
        }}
      />
    );
  }
  return (
    <View style={styles.container}>
      <VyroMap
        key={mapKey}
        style={styles.map}
        onDidFinishLoadingMap={() => setMapError(false)}
        onDidFailLoadingMap={() => setMapError(true)}
        onRegionWillChange={(e) => {
          if (e.nativeEvent.userInteraction) moved.current = true; // desde el inicio del gesto: un fix no arrebata el mapa
        }}
        onRegionDidChange={(e) => {
          const c = e.nativeEvent.center as LngLat;
          lastCenter.current = c;
          if (e.nativeEvent.userInteraction) setPickup(c);
        }}
      >
        <Camera ref={camera} initialViewState={{ center: fix ?? SANTA_CRUZ, zoom: fix ? 16 : 14 }} />
        {fix && (
          <Marker lngLat={fix}>
            <View style={styles.dot} accessibilityLabel="Tu ubicación" />
          </Marker>
        )}
      </VyroMap>

      {!mapError && <View accessible accessibilityLabel="Punto de recogida en el centro del mapa" pointerEvents="none" style={styles.pin} />}

      <View style={[styles.signOut, { top: insets.top + theme.spacing.xs }]}>
        <Button label="Perfil" variant="secondary" onPress={() => router.push('/perfil')} />
      </View>

      <View style={[styles.top, { top: insets.top + theme.spacing.xs * 2 + theme.size.ctaHeight }]} pointerEvents="box-none">
    {mapError ? (
      <Card
        title="No pudimos cargar el mapa"
        body="Revisa tu conexión e inténtalo de nuevo."
      >
        <Button label="Reintentar" onPress={() => { setMapError(false); setMapKey((k) => k + 1); }} />
      </Card>
    ) : perm === 'granted' && servicesOff ? (
      <Card
        title="Activa la ubicación"
        body="Actívala o mueve el mapa para fijar tu punto."
      >
        <Button
          label="Activar ubicación"
          onPress={() => Location.enableNetworkProviderAsync().then(check, () => {})}
        />
      </Card>
    ) : searching ? (
      <View style={[styles.banner, styles.searching]} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.colors.primary} />
        <Text variant="body16Medium">Buscando tu ubicación…</Text>
      </View>
    ) : perm === 'granted' && noFix ? (
      <Card
        title="No encontramos tu ubicación"
        body="Mueve el mapa para fijar el punto de recogida."
      />
    ) : pinMode ? (
      <Card
        title="Fija tu punto en el mapa"
        body="Mueve el mapa hasta donde quieres que te recojan."
      >
        {canAskAgain ? (
          <Button label="Permitir ubicación" onPress={request} />
        ) : (
          <Button label="Abrir ajustes" onPress={() => Linking.openSettings()} />
        )}
      </Card>
    ) : null}
      </View>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, theme.spacing.md) + theme.spacing.md }]}>
        {fix && !mapError && (
          <Pressable accessibilityRole="button" accessibilityLabel="Centrar en mi ubicación" onPress={centerOnFix} style={styles.locate}>
            <MaterialCommunityIcons name="crosshairs-gps" size={theme.size.icon} color={theme.colors.primary} />
          </Pressable>
        )}
        {__DEV__ && (
          <Link href="/dev-components" style={styles.link}>
            <Text variant="body14Medium" muted>
              Componentes (dev)
            </Text>
          </Link>
        )}
        {!mapError && (pickup || needsConfirm) && (
          <View style={styles.pickup} accessible accessibilityLabel={origin ? `Recogida: ${origin.name}` : needsConfirm ? 'Recogida sin confirmar' : 'Buscando dirección de recogida'}>
            <MaterialCommunityIcons name="circle-slice-8" size={theme.size.icon} color={theme.colors.primary} />
            {resolving ? (
              <ActivityIndicator color={theme.colors.primary} />
            ) : (
              <Text variant="body14" numberOfLines={1} style={styles.flex}>
                {origin ? `Recogida: ${origin.name}` : 'Mueve el mapa o confirma el punto de recogida'}
              </Text>
            )}
          </View>
        )}
        {!mapError && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={destination ? `Destino: ${destination.name}. Cambiar` : '¿A dónde vas?'}
            accessibilityHint="Abre la búsqueda de destino"
            onPress={() => router.push('/destino')}
            style={styles.search}
          >
            <View style={styles.flex}>
              <Text variant="body16Medium" numberOfLines={1} muted={!destination}>
                {destination ? destination.name : '¿A dónde vas?'}
              </Text>
              {!!destination?.address && (
                <Text variant="body14" muted numberOfLines={1}>
                  {destination.address}
                </Text>
              )}
            </View>
            {destination && (
              <Text variant="body14Medium" color={theme.colors.primary}>
                Cambiar
              </Text>
            )}
          </Pressable>
        )}
        {needsConfirm && !mapError && (
          <Button label="Confirmar punto de recogida" onPress={() => {
              goAfterConfirm.current = !!destination;
              setPickup(lastCenter.current ?? SANTA_CRUZ);
            }} />
        )}
        {origin && destination && !mapError && <Button label="Continuar" onPress={() => router.push('/viaje/tarifa')} />}
      </View>
    </View>
  );
}

// Explicacion previa al dialogo del sistema (solo con permiso sin decidir).
function LocationPrePrompt({ onAllow, onSkip }: { onAllow: () => void; onSkip: () => void }) {
  const insets = useSafeAreaInsets();
  const reasons = [
    { icon: 'map-marker' as const, text: 'Fijar tu punto de recogida donde estás.' },
    { icon: 'taxi' as const, text: 'Mostrarte los taxis cercanos.' },
  ];
  return (
    <View style={[styles.pre, { paddingTop: insets.top + theme.spacing['3xl'], paddingBottom: insets.bottom + theme.spacing.xl }]}>
      <View style={[styles.signOut, { top: insets.top + theme.spacing.xs }]}>
        <Button label="Perfil" variant="secondary" onPress={() => router.push('/perfil')} />
      </View>
      <View style={styles.preBody}>
        <View style={styles.preIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <MaterialCommunityIcons name="crosshairs-gps" size={theme.size.icon * 2} color={theme.colors.primary} />
        </View>
        <Text variant="title24" accessibilityRole="header">Activa tu ubicación</Text>
        <Text muted>La usamos solo mientras tienes la app abierta, para:</Text>
        {reasons.map((r) => (
          <View key={r.text} style={styles.reason} accessible accessibilityLabel={r.text}>
            <MaterialCommunityIcons name={r.icon} size={theme.size.icon} color={theme.colors.primary} />
            <Text style={styles.flex}>{r.text}</Text>
          </View>
        ))}
        <Text variant="body14" muted>Si prefieres, puedes marcar tu punto de recogida moviendo el mapa.</Text>
      </View>
      <View style={styles.preActions}>
        <Button label="Permitir ubicación" onPress={onAllow} />
        <Button label="Ahora no" variant="secondary" onPress={onSkip} />
      </View>
    </View>
  );
}

function Card({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <View style={styles.banner}>
      <Text variant="body16Medium">{title}</Text>
      <Text variant="body14" muted>{body}</Text>
      {children}
    </View>
  );
}

const PIN = theme.size.dot * 2;
const PRE_ICON = theme.size.touchMin * 2;
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.bg },
  map: { flex: 1 },
  dot: {
    width: theme.size.icon,
    height: theme.size.icon,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary,
    borderWidth: 3,
    borderColor: theme.colors.text,
  },
  pin: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: PIN,
    height: PIN,
    marginTop: -PIN / 2,
    marginLeft: -PIN / 2,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary,
    borderWidth: 3,
    borderColor: theme.colors.text,
  },
  locate: {
    alignSelf: 'flex-end',
    width: theme.size.touchMin,
    height: theme.size.touchMin,
    borderRadius: theme.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  searching: { flexDirection: 'row', alignItems: 'center' },
  pickup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.size.touchMin,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.input,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  signOut: { position: 'absolute', right: theme.size.screenPadding },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: theme.size.screenPadding, gap: theme.spacing.xs },
  link: { alignSelf: 'center', paddingVertical: theme.spacing.sm, minHeight: theme.size.touchMin },
  flex: { flex: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.size.ctaHeight,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.input,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  pre: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding, justifyContent: 'space-between' },
  preBody: { gap: theme.spacing.md },
  preActions: { gap: theme.spacing.sm },
  preIcon: { width: PRE_ICON, height: PRE_ICON, borderRadius: theme.radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface2, alignSelf: 'center' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: theme.size.touchMin },
  top: { position: 'absolute', left: theme.size.screenPadding, right: theme.size.screenPadding },
  banner: {
    gap: theme.spacing.xs,
    padding: theme.spacing.md,
    borderRadius: theme.radii.card,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
});
