import { type CameraRef, Marker, type LngLat } from '@maplibre/maplibre-react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Image, Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, MapSheet, PulseDot, RoundButton, Text, Tour, type ViewRef, VyroCamera, VyroMap } from '@/components';
import { usePressScale } from '@/components/usePressScale';
import { geoReverseTimed } from '@/lib/geo';
import { hapticSoft } from '@/lib/haptics';
import { closesGesture, distanceM, originAfterGesture, pickupAfterRefocus } from '@/lib/rideCore';
import { routeFor } from '@/lib/rideUi';
import { useActiveRide } from '@/lib/useRide';
import { useOnboarding } from '@/store/onboarding';
import { SAVED_KINDS, SAVED_LABEL, useTripDraft, type Place, type SavedKind } from '@/store/tripDraft';
import { useAppMode } from '@/store/appMode';
import { theme } from '@/theme/theme';

const SANTA_CRUZ: LngLat = [-63.1821, -17.7833];
const PADDING = { bottom: theme.size.sheetRest }; // el centro del mapa es el centro de lo visible sobre la hoja; cada movimiento de cámara lo repite o lo pierde

type Perm = 'loading' | 'ask' | 'granted' | 'denied';

export default function Index() {
  const mode = useAppMode((s) => s.mode);
  if (mode === 'driver') return <Redirect href="/conductor" />;
  return <PassengerHome />;
}

function PassengerHome() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // useRouter (contexto), no el `router` global: tras recrearse la actividad (p. ej. cambio de letra del sistema) el global queda sin enlazar y lanza "imperative router is unavailable".
  const router = useRouter();
  // Reanudar: al abrir la app (o volver al inicio) con un viaje abierto, ir a la pantalla de su estado.
  const { status, unknown: rideUnknown } = useActiveRide();
  // Elementos que señala el tour.
  const searchRef = useRef<ViewRef>(null);
  const pickupRowRef = useRef<ViewRef>(null);
  const shortcutsRef = useRef<ViewRef>(null);
  const profileRef = useRef<ViewRef>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  useFocusEffect(
    useCallback(() => {
      const to = routeFor(status);
      if (to) router.push(to);
    }, [status, router]),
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
  const setDestination = useTripDraft((s) => s.setDestination);
  const saved = useTripDraft((s) => s.saved);
  // Un guardado o el destino ya elegido no se repiten como reciente.
  const recent = useTripDraft((s) => s.recents).find((r) => ![saved.home, saved.work, destination].some((p) => p && p.lat === r.lat && p.lng === r.lng));
  const lastCenter = useRef<LngLat | null>(null);
  const pickupRef = useRef<LngLat | null>(null);
  const goAfterConfirm = useRef(false);
  // Doble toque: la primera pantalla de tarifa tapa el inicio, así que el cerrojo se suelta al recuperar el foco (al volver atrás).
  const going = useRef(false);
  const toTarifa = useCallback(() => {
    if (going.current) return;
    going.current = true;
    router.push('/viaje/tarifa');
  }, [router]);
  useEffect(() => {
    if (focused) going.current = false;
  }, [focused]);
  const prevOrigin = useRef<Place | null>(null); // origen vigente al empezar un gesto: se restaura si el mapa no llegó a moverse
  const gesture = useRef(false); // hay un gesto abierto (Will con userInteraction sin su Did)
  const [settling, setSettling] = useState(false); // gesto del usuario en curso: sin geocodificar ni dar por bueno el origen viejo
  const ll = (p: LngLat | null) => (p ? { lng: p[0], lat: p[1] } : null);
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
      // setStop y no jumpTo (que es void en el tipo): con la cámara nativa sin montar rechaza, y ese caso lo cubre onDidFinishLoadingMap.
      camera.current?.setStop({ center: c, zoom: 16, padding: PADDING, duration: 0 }).catch(() => {});
    };
    // Centro instantaneo con la ultima posicion conocida (<2 min, <100 m); el watch afina el dato del punto azul.
    Location.getLastKnownPositionAsync({ maxAge: 120_000, requiredAccuracy: 100 }).then((l) => !gone && l && onFix(l.coords), () => {});
    Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 10 }, ({ coords }) => onFix(coords)).then(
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
    if (!pickup || !focused || settling) return;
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
  }, [pickup?.[0], pickup?.[1], hasOrigin, focused, settling, setOrigin]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tras confirmar el punto sin GPS, con destino ya elegido se sigue a tarifa cuando la direccion queda lista.
  useEffect(() => {
    if (focused && goAfterConfirm.current && origin && destination) {
      goAfterConfirm.current = false;
      toTarifa();
    }
  }, [focused, origin, destination, toTarifa]);

  // Cierra un gesto abierto sin esperar su DidChange (Centrar, recarga del mapa, pérdida de foco). El origen NO se restaura: no se sabe dónde quedó el mapa.
  const cutGesture = useRef(false); // el gesto se cortó sin su DidChange: al volver el foco se toma el centro real
  const endGesture = useCallback(() => {
    if (!gesture.current) return;
    gesture.current = false;
    cutGesture.current = true;
    prevOrigin.current = null;
    setSettling(false);
  }, []);
  useEffect(() => {
    if (!focused) {
      endGesture();
      return;
    }
    const c = pickupAfterRefocus(cutGesture.current, ll(pickupRef.current), ll(lastCenter.current));
    cutGesture.current = false;
    if (c) setPickup([c.lng, c.lat]);
  }, [focused, endGesture]);
  // Mapa con error o recargado: la cámara vuelve al fix (o a la ciudad), así que el punto se vuelve a fijar ahí o se pide confirmar.
  useEffect(() => {
    endGesture();
    cutGesture.current = false;
    moved.current = false;
    centered.current = !!fix;
    setPickup(fix); // eslint-disable-line react-hooks/set-state-in-effect -- la recarga reinicia la cámara
  }, [mapError, mapKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const centerOnFix = () => {
    if (!fix) return;
    endGesture();
    cutGesture.current = false; // el punto es el fix, no el centro del mapa
    moved.current = false;
    setPickup(fix);
    camera.current?.easeTo({ center: fix, zoom: 16, padding: PADDING, duration: 500 });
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
  // Avisos de estado (mapa, ubicación, fijar punto): dentro de la hoja, no sobre el mapa, para no tapar el punto.
  const notice =
    mapError ? (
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
    ) : null;
  const compact = !!notice && !origin; // sin punto aún solo se muestra lo necesario para fijarlo
  return (
    <View style={styles.container}>
      <VyroMap
        key={mapKey}
        style={styles.map}
        attributionPosition={{ top: insets.top + theme.spacing.xs, left: theme.size.wordmarkWidth + theme.spacing.md * 2 }} // junto a la marca, no encima
        onDidFinishLoadingMap={() => {
          setMapError(false);
          setMapLoaded(true);
          // Un fix que llegó antes que la cámara nativa se perdía: el mapa quedaba en el centro de la ciudad con la recogida en otro punto.
          if (fix && centered.current && !moved.current) {
            setPickup(fix); // el pin y el punto de recogida son el mismo
            camera.current?.setStop({ center: fix, zoom: 16, padding: PADDING, duration: 0 }).catch(() => {});
          }
        }}
        onDidFailLoadingMap={() => setMapError(true)}
        onRegionWillChange={(e) => {
          if (!e.nativeEvent.userInteraction) return;
          moved.current = true; // desde el inicio del gesto: un fix no arrebata el mapa
          goAfterConfirm.current = false; // un gesto nuevo cancela el "seguir a tarifa" pendiente
          // El origen deja de valer desde que el dedo toca el mapa, no cuando se detiene: así ningún atajo ni /destino navegan con el punto viejo.
          const cur = useTripDraft.getState().origin; // idempotente: varios eventos Will antes de soltar no pisan el origen guardado
          if (cur) {
            prevOrigin.current = cur;
            setOrigin(null);
          }
          gesture.current = true;
          setSettling(true);
        }}
        onRegionDidChange={(e) => {
          const c = e.nativeEvent.center as LngLat;
          lastCenter.current = c;
          if (!closesGesture(gesture.current, !!e.nativeEvent.userInteraction)) return;
          gesture.current = false;
          const keep = originAfterGesture(prevOrigin.current, { lat: c[1], lng: c[0] });
          prevOrigin.current = null;
          cutGesture.current = false;
          if (keep) setOrigin(keep); // el gesto no movió el centro: no se queda sin origen para siempre
          setPickup(c);
          setSettling(false);
        }}
      >
        <VyroCamera ref={camera} initialViewState={{ center: fix ?? SANTA_CRUZ, zoom: fix ? 16 : 14, padding: PADDING }} />
        {fix && (
          <Marker lngLat={fix}>
            <View style={styles.dot} accessibilityLabel="Tu ubicación" />
          </Marker>
        )}
      </VyroMap>

      {!mapError && (
        <View accessible accessibilityLabel="Punto de recogida en el centro del mapa" pointerEvents="none" style={styles.pin}>
          <PulseDot color={theme.colors.primary} />
        </View>
      )}

      <Header insets={insets} profileRef={profileRef} />

      <MapSheet
        maxHeight={height - (height - theme.size.sheetRest) / 2 - theme.size.pulse / 2 - theme.spacing.sm} // con letra grande el pin no queda tapado por la hoja
          above={fix && !mapError ? <RoundButton icon="crosshairs-gps" label="Centrar en mi ubicación" onPress={centerOnFix} /> : undefined}
          footer={
            mapError ? undefined : needsConfirm ? (
              <Button
                label="Confirmar punto de recogida"
                onPress={() => {
                  hapticSoft();
                  goAfterConfirm.current = !!destination;
                  setPickup(lastCenter.current ?? SANTA_CRUZ);
                }}
              />
            ) : origin && destination ? (
              <Button label="Continuar" onPress={() => toTarifa()} />
            ) : undefined
          }
        >
        {notice}
        {!mapError && (pickup || needsConfirm) && (
          <View ref={pickupRowRef} collapsable={false} style={styles.pickup} accessible accessibilityLabel={origin ? `Recogida: ${origin.name}` : needsConfirm ? 'Recogida sin confirmar' : 'Buscando dirección de recogida'}>
            <MaterialCommunityIcons name="map-marker-outline" size={theme.size.icon} color={theme.colors.textMuted} />
            {resolving ? (
              <ActivityIndicator color={theme.colors.primary} />
            ) : (
              <Text variant="body14" muted numberOfLines={origin ? 1 : 2} style={styles.flex}>
                {origin ? `Recogida: ${origin.name}` : 'Mueve el mapa o confirma el punto de recogida'}
              </Text>
            )}
          </View>
        )}
        {!mapError && (
          <View ref={searchRef} collapsable={false}>
            <Tap
              accessibilityLabel={destination ? `Destino: ${destination.name}. Cambiar` : '¿A dónde vas?'}
              accessibilityHint="Abre la búsqueda de destino"
              onPress={() => router.push('/destino')}
              style={styles.search}
            >
              <View style={styles.flex}>
                <Text variant={destination ? 'body16Medium' : 'title20'} numberOfLines={1}>
                  {destination ? destination.name : '¿A dónde vas?'}
                </Text>
                {!!destination?.address && (
                  <Text variant="body14" muted numberOfLines={1}>
                    {destination.address}
                  </Text>
                )}
              </View>
              <View style={styles.searchChip} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <MaterialCommunityIcons name="magnify" size={theme.size.icon + 2} color={theme.colors.onPrimary} />
              </View>
            </Tap>
          </View>
        )}
        {!mapError && !compact && (
          <View ref={shortcutsRef} collapsable={false} style={styles.shortcuts}>
            {SAVED_KINDS.map((k) => (
              <Shortcut
                key={k}
                kind={k}
                place={saved[k]}
                onPick={(p) => {
                  setDestination(p);
                  if (origin) toTarifa();
                  else goAfterConfirm.current = true; // el punto nuevo aún se resuelve: se sigue solo cuando quede listo
                }}
              />
            ))}
          </View>
        )}
        {!mapError && !compact && !!recent && (
          <Tap
            accessibilityLabel={`${recent.name}. ${recent.address}`}
            onPress={() => {
              setDestination(recent);
              if (origin) toTarifa();
              else goAfterConfirm.current = true;
            }}
            style={styles.recent}
          >
            <MaterialCommunityIcons name="history" size={theme.size.icon} color={theme.colors.textMuted} />
            <Text variant="body16Medium" numberOfLines={1} style={styles.flex}>{recent.name}</Text>
            {!!recent.address && <Text variant="body14" muted numberOfLines={1} style={styles.recentAddress}>{recent.address}</Text>}
          </Tap>
        )}
      </MapSheet>

      <Tour
        id="passenger-home"
        active={focused && mapLoaded && !!origin && !notice && !rideUnknown && !routeFor(status)}
        steps={[
          { target: searchRef, title: 'Dinos a dónde vas', text: 'Escribe tu destino y tú pones cuánto pagas.' },
          { target: pickupRowRef, title: 'Tu punto de recogida', text: 'Ahí te buscan. Si está mal, mueve el mapa.' },
          { target: shortcutsRef, title: 'Casa y Trabajo', text: 'Guárdalos una vez y pídelos con un toque.' },
          { target: profileRef, title: 'Tu perfil', text: 'Historial, soporte y tu contacto de confianza.' },
        ]}
      />
    </View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Fila tocable de la hoja con la presión estándar (.97 en 90 ms).
function Tap({ children, style, onPress, accessibilityLabel, accessibilityHint }: { children: React.ReactNode; style: object; onPress: () => void; accessibilityLabel: string; accessibilityHint?: string }) {
  const press = usePressScale();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={[style, press.style]}
    >
      {children}
    </AnimatedPressable>
  );
}

// Casa / Trabajo: con lugar guardado va directo; sin guardar abre el mapa para fijarlo (mismo flujo que la búsqueda de destino).
function Shortcut({ kind, place, onPick }: { kind: SavedKind; place: Place | undefined; onPick: (p: Place) => void }) {
  const router = useRouter();
  const label = SAVED_LABEL[kind];
  return (
    <Tap
      accessibilityLabel={place ? `${label}. ${place.address}` : `Agregar ${label.toLowerCase()}`}
      onPress={() => (place ? onPick(place) : router.push({ pathname: '/fijar-destino', params: { guardar: kind } }))}
      style={styles.shortcut}
    >
      <MaterialCommunityIcons name={kind === 'home' ? 'home-outline' : 'briefcase-outline'} size={theme.size.icon} color={place ? theme.colors.text : theme.colors.textMuted} />
      <Text variant="body16Medium" muted={!place} numberOfLines={1}>{label}</Text>
    </Tap>
  );
}

// Marca y perfil sobre el mapa.
function Header({ insets, profileRef }: { insets: { top: number }; profileRef?: React.Ref<ViewRef> }) {
  const router = useRouter();
  return (
    <>
      <Image
        source={require('../../assets/images/vyro-wordmark-light.png')}
        accessibilityRole="image"
        accessibilityLabel="Vyro"
        resizeMode="contain"
        style={[styles.wordmark, { top: insets.top + theme.spacing.xs + (theme.size.touchMin - theme.size.wordmarkHeight) / 2 }]}
      />
      <View ref={profileRef} collapsable={false} style={[styles.profile, { top: insets.top + theme.spacing.xs }]}>
        <RoundButton icon="account-outline" label="Perfil" onPress={() => router.push('/perfil')} />
      </View>
    </>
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
      <Header insets={insets} />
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
  // Misma franja que el relleno de la cámara: el pin queda en el centro de lo que se ve sobre la hoja, que es el punto elegido.
  pin: { position: 'absolute', top: 0, left: 0, right: 0, bottom: theme.size.sheetRest, alignItems: 'center', justifyContent: 'center' },
  searching: { flexDirection: 'row', alignItems: 'center' },
  pickup: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, minHeight: theme.spacing.xl },
  profile: { position: 'absolute', right: theme.spacing.sm },
  wordmark: { position: 'absolute', left: theme.spacing.md, width: theme.size.wordmarkWidth, height: theme.size.wordmarkHeight },
  flex: { flex: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.size.searchHeight,
    paddingLeft: theme.spacing.md,
    paddingRight: theme.spacing.xs,
    borderRadius: theme.radii.field,
    backgroundColor: theme.colors.surface2,
  },
  searchChip: { width: theme.size.searchChip, height: theme.size.searchChip, borderRadius: theme.radii.input, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primary },
  shortcuts: { flexDirection: 'row', gap: theme.spacing.xs },
  shortcut: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    minHeight: theme.size.touchMin,
    paddingHorizontal: theme.spacing.xs,
    borderRadius: theme.radii.field,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  recent: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: theme.size.touchMin, paddingHorizontal: theme.spacing['2xs'] },
  recentAddress: { maxWidth: '40%' },
  pre: { flex: 1, backgroundColor: theme.colors.bg, paddingHorizontal: theme.size.screenPadding, justifyContent: 'space-between' },
  preBody: { gap: theme.spacing.md },
  preActions: { gap: theme.spacing.sm },
  preIcon: { width: PRE_ICON, height: PRE_ICON, borderRadius: theme.radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface2, alignSelf: 'center' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: theme.size.touchMin },
  banner: { gap: theme.spacing.xs, padding: theme.spacing.md, borderRadius: theme.radii.field, backgroundColor: theme.colors.surface2 },
});
