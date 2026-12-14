import { Camera, type LngLat } from '@maplibre/maplibre-react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text, VyroMap } from '@/components';
import { geoReverseTimed, inBolivia } from '@/lib/geo';
import { useTripDraft, type SavedKind, SAVED_LABEL } from '@/store/tripDraft';
import { theme } from '@/theme/theme';

const SANTA_CRUZ: LngLat = [-63.1821, -17.7833];

export default function FijarDestino() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const origin = useTripDraft((s) => s.origin);
  const setDestination = useTripDraft((s) => s.setDestination);
  const savePlace = useTripDraft((s) => s.savePlace);
  // ?guardar=home|work: modo "guardar lugar" (no cambia el destino, vuelve a la busqueda).
  const { guardar } = useLocalSearchParams<{ guardar?: SavedKind }>();
  const saveKind = guardar === 'home' || guardar === 'work' ? guardar : null;
  const saveLabel = saveKind ? SAVED_LABEL[saveKind].toLowerCase() : '';
  const [start] = useState<LngLat>(origin ? [origin.lng, origin.lat] : SANTA_CRUZ);
  const [outside, setOutside] = useState(false);
  const [point, setPoint] = useState<LngLat>(start); // centro cuando el mapa se detiene
  const [resolved, setResolved] = useState<{ key: string; name: string; address: string } | null>(null);
  const [slowKey, setSlowKey] = useState(''); // la direccion tardo mas de 4 s: se permite confirmar con coordenadas
  const key = `${point[0]},${point[1]}`;
  const resolving = resolved?.key !== key && slowKey !== key;

  // Direccion del punto al detenerse el mapa (debounce de 800 ms por la cuota del servicio geo); se muestra en el chip y se reutiliza al confirmar.
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      geoReverseTimed(point[1], point[0]).then(
        (r) => live && setResolved({ key, name: r.name, address: r.address }),
        () => live && setSlowKey(key), // timeout o error: se permite confirmar con coordenadas
      );
    }, 800);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [point, key]);

  const done = useRef(false); // doble toque en Confirmar: una sola navegación (la pantalla se cierra al terminar)
  const confirm = () => {
    if (done.current) return;
    const [lng, lat] = point;
    if (!inBolivia({ lat, lng })) {
      setOutside(true);
      return;
    }
    setOutside(false);
    done.current = true;
    const r = resolved?.key === key ? resolved : null;
    const name = r?.name || 'Punto en el mapa';
    const address = r?.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    if (saveKind) {
      savePlace(saveKind, { name: SAVED_LABEL[saveKind], address, lat, lng });
      router.back();
      return;
    }
    setDestination({ name, address, lat, lng });
    router.dismissTo('/');
    if (origin) router.push('/viaje/tarifa'); // con origen listo se salta el "Continuar" del inicio
  };

  return (
    <View style={styles.container}>
      <VyroMap
        style={styles.map}
        onRegionDidChange={(e) => {
          setPoint(e.nativeEvent.center as LngLat);
        }}
      >
        <Camera initialViewState={{ center: start, zoom: origin ? 16 : 14 }} />
      </VyroMap>
      <View pointerEvents="none" style={[styles.hint, { top: insets.top + theme.spacing.xs }]}>
        <View style={styles.chip}>
          <Text variant="body14" numberOfLines={2}>
            {resolving ? 'Buscando dirección…' : resolved?.key === key && (resolved.name || resolved.address) ? [resolved.name, resolved.address].filter(Boolean).join(', ') : saveKind ? `Mueve el mapa hasta tu ${saveLabel}` : 'Mueve el mapa hasta el punto de destino'}
          </Text>
        </View>
      </View>
      <View accessible accessibilityLabel={saveKind ? `Tu ${saveLabel} en el centro del mapa` : 'Destino en el centro del mapa'} pointerEvents="none" style={styles.pin} />
      <View style={[styles.bottom, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        {outside && (
          <Text color={theme.colors.danger} accessibilityLiveRegion="polite">
            {saveKind ? `Tu ${saveLabel} debe estar en Bolivia.` : 'Ese punto está fuera de Bolivia.'}
          </Text>
        )}
        <Button label={saveKind ? `Guardar ${saveLabel}` : 'Confirmar destino'} onPress={confirm} disabled={resolving} />
        <Button label="Volver" variant="secondary" onPress={() => router.back()} />
      </View>
    </View>
  );
}

const PIN = theme.size.dot * 2;
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.bg },
  map: { flex: 1 },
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
    shadowColor: theme.colors.bg,
    shadowOpacity: 1,
    shadowRadius: theme.spacing['2xs'],
    elevation: theme.spacing.xs,
  },
  hint: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: theme.size.screenPadding },
  chip: { paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs, borderRadius: theme.radii.pill, backgroundColor: theme.colors.surface },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: theme.size.screenPadding, gap: theme.spacing.xs },
});
