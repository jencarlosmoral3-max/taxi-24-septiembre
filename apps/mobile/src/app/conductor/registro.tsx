import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, DateField, Text, TextField } from '@/components';
import { PhotoSlot } from '@/components/driver/PhotoSlot';
import { useSession } from '@/lib/auth';
import { getMyName, pruneDriverDocs, submitDriverApplication, uploadDriverDoc } from '@/lib/driver';
import { buildApplication, docPath, fromYmd, MAX_PHOTO_BYTES, photoMeta, type DriverApplication, type Ownership, type PhotoKey } from '@/lib/driverCore';
import type { VehicleKind } from '@/lib/labels';
import { rideErrorCode, rideErrorMessage, uuidv4 } from '@/lib/rideCore';
import { driverAppKey, useDriverApplication } from '@/lib/useDriver';
import { theme } from '@/theme/theme';

const TITLES = ['Tus datos', 'Documentos', 'Tu vehículo', 'Fotos finales'];
const REQUIRED = 'Obligatorio';
const MAX_YEAR = new Date().getFullYear() + 1;

type Form = {
  name: string; ci: string; member: string; ownership: Ownership | ''; ownerName: string;
  kind: VehicleKind; plate: string; brand: string; model: string; color: string; year: string; ruat: string;
};
// Fechas de SOAT e inspección: propuestas del conductor; el sindicato las confirma o corrige al revisar.
type Dates = { soat: Date | null; inspection: Date | null };
const NO_DATES: Dates = { soat: null, inspection: null };
const EMPTY: Form = { name: '', ci: '', member: '', ownership: '', ownerName: '', kind: 'taxi', plate: '', brand: '', model: '', color: '', year: '', ruat: '' };
// Placeholders segun el tipo de vehiculo.
const HINTS = {
  taxi: { brand: 'Toyota', model: 'Corolla', color: 'Blanco' },
  moto: { brand: 'Honda', model: 'XR150', color: 'Rojo' },
} as const;
const startOfToday = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};
const maxExpiry = () => {
  const d = startOfToday();
  d.setDate(d.getDate() + 3650); // mismo tope que el servidor
  return d;
};
// Opcional; si hay fecha no puede estar vencida (el selector ya lo impide, esto cubre el cambio de día con el formulario abierto).
const dateError = (d: Date | null, subject: string) => (d && d < startOfToday() ? `${subject} vencido` : undefined);
const PHOTOS: Record<PhotoKey, string> = {
  license: 'Licencia de conducir',
  ciFront: 'Carnet de identidad (anverso)',
  ciBack: 'Carnet de identidad (reverso)',
  car: 'Foto del vehículo',
  selfie: 'Selfie',
  ruat: 'RUAT',
  soat: 'SOAT',
  roseta: 'Roseta de inspección',
};
// uri = foto recien elegida; path = ya esta en el servidor (subida en un intento anterior o de una solicitud previa).
// Una foto subida en esta sesion conserva su uri: si el servidor no la ve (document_not_found) se vuelve a subir.
type Photo = { uri?: string; mime?: string; path?: string; note?: string };
type Photos = Partial<Record<PhotoKey, Photo>>;

// Devuelve los errores de un paso (vacio = valido).
type Errors = Partial<Record<keyof Form | keyof Dates | 'photos', string>>;
const STEP_PHOTOS: Partial<Record<number, PhotoKey[]>> = { 1: ['license', 'ciFront', 'ciBack', 'ruat', 'soat', 'roseta'], 3: ['car', 'selfie'] };
function validate(step: number, f: Form, dates: Dates, photos: Photos): Errors {
  const e: Errors = {};
  if (STEP_PHOTOS[step]?.some((k) => !photos[k]?.uri && !photos[k]?.path)) e.photos = 'Agrega todas las fotos para continuar';
  const required: (keyof Form)[] = step === 0 ? ['name', 'ci', 'member', 'ownership', ...(f.ownership === 'hired' ? ['ownerName' as const] : [])] : step === 2 ? ['plate', 'brand', 'model', 'color', 'year', 'ruat'] : [];
  for (const k of required) if (!f[k].trim()) e[k] = REQUIRED;
  if (step === 0 && !e.name && f.name.trim().length < 3) e.name = 'Escribe tu nombre completo';
  if (step === 0 && !e.ci && !/^\d{5,10}(-[0-9][A-Za-z])?$/.test(f.ci.trim())) e.ci = 'Solo números, con complemento opcional, p. ej. 1234567 o 1234567-1B';
  if (step === 0 && !e.member && !/^[A-Za-z0-9-]{1,20}$/.test(f.member.trim())) e.member = 'Solo letras, números y guion, hasta 20 caracteres';
  if (step === 0 && !e.name && f.name.trim().length > 120) e.name = 'El nombre es demasiado largo';
  if (step === 0 && f.ownership === 'hired' && !e.ownerName && f.ownerName.trim().length < 2) e.ownerName = 'Escribe el nombre del propietario';
  if (step === 2) {
    if (!e.plate && !/^[A-Z0-9]{5,8}$/.test(f.plate.replace(/[\s-]/g, '').toUpperCase())) e.plate = 'La placa debe tener de 5 a 8 letras o números';
    for (const k of ['brand', 'model', 'color'] as const) if (!e[k] && f[k].trim().length > 40) e[k] = 'Máximo 40 caracteres';
    if (!e.ruat && f.ruat.trim().length > 30) e.ruat = 'Máximo 30 caracteres';
    if (!e.year && (!/^\d{4}$/.test(f.year) || +f.year < 1980 || +f.year > MAX_YEAR)) e.year = 'Año de 4 dígitos, p. ej. 2016';
    const soat = dateError(dates.soat, 'Tu SOAT está');
    if (soat) e.soat = soat;
    const inspection = dateError(dates.inspection, 'Tu inspección vehicular está');
    if (inspection) e.inspection = inspection;
  }
  return e;
}

// Datos previos para "Corregir y reenviar": lo que el conductor ya envio. Las fotos rechazadas no se reutilizan.
function prefill(a: DriverApplication | null | undefined, name: string): { form: Form; photos: Photos; dates: Dates } {
  const photos: Photos = {};
  for (const [k, d] of Object.entries(a?.documents ?? {}) as [PhotoKey, NonNullable<DriverApplication['documents'][PhotoKey]>][]) {
    photos[k] = d.status === 'rejected' ? { note: `Rechazada${d.reason ? `: ${d.reason}` : ''}. Sube otra.` } : { path: d.path };
  }
  const v = a?.vehicle;
  if (!a || !v) return { form: { ...EMPTY, name }, photos, dates: NO_DATES };
  // Una fecha ya vencida no se reutiliza (el selector no la admite).
  const alive = (s: string | null) => { const d = fromYmd(s); return d && d >= startOfToday() ? d : null; };
  return {
    photos,
    dates: { soat: alive(v.soatExpiresAt), inspection: alive(v.inspectionExpiresAt) },
    form: { ...EMPTY, name, ci: a.ci, member: a.unionNumber, ownership: v.ownership, ownerName: v.ownerName ?? '', kind: v.kind, plate: v.plate, brand: v.brand, model: v.model, color: v.color, year: String(v.year), ruat: v.ruat },
  };
}

export default function Registro() {
  const uid = useSession()?.user.id;
  const app = useDriverApplication();
  const name = useQuery({ queryKey: ['my-name', uid], enabled: !!uid, staleTime: Infinity, queryFn: () => getMyName(uid!) });
  const insets = useSafeAreaInsets();
  if (app.isPending || name.isPending) {
    return (
      <View style={[styles.root, styles.loading, { paddingTop: insets.top }]}>
        <ActivityIndicator color={theme.colors.primary} />
      </View>
    );
  }
  if (app.isError || name.isError) {
    return (
      <View style={[styles.root, styles.loading, { paddingTop: insets.top }]}>
        <Text variant="title20">No pudimos cargar tu solicitud</Text>
        <Text muted>Revisa tu conexión e inténtalo de nuevo.</Text>
        <Button label="Reintentar" onPress={() => { app.refetch(); name.refetch(); }} />
        <Button label="Cerrar" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }
  return <RegistroForm initial={prefill(app.data, name.data ?? '')} />;
}

function RegistroForm({ initial }: { initial: { form: Form; photos: Photos; dates: Dates } }) {
  const insets = useSafeAreaInsets();
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [f, setF] = useState<Form>(initial.form);
  const [dates, setDates] = useState<Dates>(initial.dates);
  const [tried, setTried] = useState(false);
  const [photos, setPhotos] = useState<Photos>(initial.photos);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string>();
  const set = (k: keyof Form) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const errors = tried ? validate(step, f, dates, photos) : {};
  const last = step === TITLES.length - 1;

  const back = useCallback(() => {
    if (sending) return true;
    if (step === 0) return false;
    setStep((s) => s - 1);
    setTried(false);
    return true;
  }, [step, sending]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back);
    return () => sub.remove();
  }, [back]);

  // Sube las fotos que faltan (la ruta queda guardada: un reintento no vuelve a subirlas) y luego envia la solicitud.
  const busy = useRef(false); // ref: dos toques seguidos no abren dos envios antes de que React pinte `sending`
  const send = async () => {
    if (!uid || busy.current) return;
    busy.current = true;
    setSending(true);
    setSendError(undefined);
    let uploaded: PhotoKey[] = [];
    let pruned = true;
    try {
      const paths: Partial<Record<PhotoKey, string>> = {};
      uploaded = [];
      // Los objetos de documentos rechazados o de intentos viejos cuentan para el tope de 20: se borran antes de subir.
      pruned = await pruneDriverDocs(uid, Object.values(photos).flatMap((ph) => (ph?.path ? [ph.path] : [])));
      await Promise.all(
        (Object.keys(PHOTOS) as PhotoKey[]).map(async (k) => {
          const ph = photos[k];
          if (ph?.path) paths[k] = ph.path;
          else if (ph?.uri) {
            const meta = photoMeta(ph.mime)!; // validada al elegir
            const path = docPath(uid, k, uuidv4(), meta.ext);
            await uploadDriverDoc(path, ph.uri, meta.contentType);
            uploaded.push(k);
            setPhotos((p) => ({ ...p, [k]: { ...p[k], path } }));
            paths[k] = path;
          }
        }),
      );
      await submitDriverApplication(buildApplication(f, paths, dates));
      await qc.invalidateQueries({ queryKey: driverAppKey(uid) });
      router.replace('/conductor/pendiente');
    } catch (e) {
      // El servidor no ve alguna foto: se descartan las rutas de esta sesion para que el reintento las suba de nuevo.
      if (rideErrorCode(e) === 'document_not_found') setPhotos((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, uploaded.includes(k as PhotoKey) ? { uri: v?.uri, mime: v?.mime } : v])) as Photos);
      if (rideErrorCode(e) === 'invalid_vehicle_dates') setStep(2); // las fechas se editan en el paso del vehículo
      setSendError(rideErrorCode(e) === 'photo_quota' && !pruned ? 'No pudimos limpiar tus fotos anteriores y llegaste al máximo. Revisa tu conexión y toca Reintentar.' : rideErrorMessage(e));
    } finally {
      busy.current = false;
      setSending(false);
    }
  };
  const next = () => {
    if (Object.keys(validate(step, f, dates, photos)).length) return setTried(true);
    setTried(false);
    if (last) send();
    else setStep(step + 1);
  };
  const choose = async (k: PhotoKey, source: 'camera' | 'library') => {
    try {
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
      if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        return Alert.alert('Sin permiso de cámara', 'Actívalo en los ajustes del teléfono o elige la foto de tu galería.');
      }
      const res = await (source === 'camera' ? ImagePicker.launchCameraAsync(opts) : ImagePicker.launchImageLibraryAsync(opts));
      const a = res.canceled ? undefined : res.assets[0];
      if (!a?.uri) return;
      if (a.fileSize != null && a.fileSize > MAX_PHOTO_BYTES) return Alert.alert('Foto muy pesada', rideErrorMessage({ message: 'photo_too_large' }));
      if (!photoMeta(a.mimeType)) return Alert.alert('Formato no válido', rideErrorMessage({ message: 'photo_format' }));
      setPhotos((p) => ({ ...p, [k]: { uri: a.uri, mime: a.mimeType ?? undefined } }));
    } catch {
      Alert.alert('No pudimos abrir la foto', 'Inténtalo de nuevo.');
    }
  };
  const pick = (k: PhotoKey) =>
    Alert.alert(PHOTOS[k], 'Procura que se vea clara y completa.', [
      { text: 'Cámara', onPress: () => choose(k, 'camera') },
      { text: 'Galería', onPress: () => choose(k, 'library') },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  const slot = (k: PhotoKey) => {
    const ph = photos[k];
    return <PhotoSlot key={k} label={PHOTOS[k]} ready={!!ph?.uri || !!ph?.path} note={ph?.uri || ph?.path ? undefined : ph?.note} disabled={sending} onPress={() => pick(k)} />;
  };
  const choice = <T extends string>(label: string, value: T, current: string, onPick: (v: T) => void, icon?: 'car' | 'motorbike') => (
    <Pressable
      key={value}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: current === value }}
      onPress={() => onPick(value)}
      style={[styles.choice, current === value && styles.choiceOn]}
    >
      {!!icon && <MaterialCommunityIcons name={icon} size={theme.size.icon * 1.2} color={theme.colors.text} />}
      <Text variant="body16Medium" style={styles.flex}>{label}</Text>
      <MaterialCommunityIcons name={current === value ? 'radiobox-marked' : 'radiobox-blank'} size={theme.size.icon} color={current === value ? theme.colors.primary : theme.colors.textMuted} />
    </Pressable>
  );
  const field = (k: keyof Form, label: string, extra: object = {}) => (
    <TextField label={label} value={f[k]} onChangeText={set(k)} error={errors[k]} {...extra} />
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.root, { paddingTop: insets.top + theme.spacing.xs }]}>
      <View style={styles.header}>
        {step > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Paso anterior" onPress={back} style={styles.back}>
            <MaterialCommunityIcons name="arrow-left" size={theme.size.icon * 1.2} color={theme.colors.text} />
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar registro" onPress={() => router.back()} style={styles.back}>
            <MaterialCommunityIcons name="close" size={theme.size.icon * 1.2} color={theme.colors.text} />
          </Pressable>
        )}
        <View style={styles.flex}>
          <Text variant="body14Medium" muted accessibilityLabel={`Paso ${step + 1} de ${TITLES.length}`}>
            Paso {step + 1}/{TITLES.length}
          </Text>
          <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {TITLES.map((t, i) => (
              <View key={t} style={[styles.bar, i <= step && styles.barOn]} />
            ))}
          </View>
        </View>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text variant="title24" accessibilityRole="header">
          {TITLES[step]}
        </Text>
        {step === 0 && (
          <>
            {field('name', 'Nombre completo', { autoCapitalize: 'words', textContentType: 'name', maxLength: 120 })}
            {field('ci', 'Carnet de identidad (CI)', { autoCapitalize: 'characters', autoCorrect: false, maxLength: 13, placeholder: '1234567 o 1234567-1B' })}
            {field('member', 'Número interno / de socio del sindicato', { maxLength: 20, autoCapitalize: 'characters', autoCorrect: false })}
            <View accessibilityRole="radiogroup" accessibilityLabel="¿Eres propietario del vehículo o chofer?" style={styles.group}>
              <Text variant="body14Medium" muted>¿Eres propietario del vehículo o chofer?</Text>
              {choice('Propietario', 'owner', f.ownership, set('ownership'))}
              {choice('Chofer', 'hired', f.ownership, set('ownership'))}
              {!!errors.ownership && <Text variant="body14" color={theme.colors.danger} accessibilityLiveRegion="polite">{errors.ownership}</Text>}
            </View>
            {f.ownership === 'hired' && field('ownerName', 'Nombre del propietario', { autoCapitalize: 'words', maxLength: 120 })}
          </>
        )}
        {step === 1 && (
          <>
            <Text muted>Toma cada foto con buena luz y que se lea todo. Puedes usar la cámara o tu galería.</Text>
            {slot('license')}
            {slot('ciFront')}
            {slot('ciBack')}
            {slot('ruat')}
            {slot('soat')}
            {slot('roseta')}
            {!!errors.photos && <Text color={theme.colors.danger}>{errors.photos}</Text>}
          </>
        )}
        {step === 2 && (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel="Tipo de vehículo" style={styles.group}>
              <Text variant="body14Medium" muted>Tipo de vehículo</Text>
              {choice('Taxi', 'taxi', f.kind, set('kind') as (v: VehicleKind) => void, 'car')}
              {choice('Moto', 'moto', f.kind, set('kind') as (v: VehicleKind) => void, 'motorbike')}
            </View>
            <TextField label="Placa" value={f.plate} onChangeText={(v) => set('plate')(v.toUpperCase())} error={errors.plate} autoCapitalize="characters" autoCorrect={false} maxLength={10} placeholder="1234ABC" />
            {field('brand', 'Marca', { autoCapitalize: 'words', maxLength: 40, placeholder: HINTS[f.kind].brand })}
            {field('model', 'Modelo', { autoCapitalize: 'words', maxLength: 40, placeholder: HINTS[f.kind].model })}
            {field('color', 'Color', { autoCapitalize: 'words', maxLength: 40, placeholder: HINTS[f.kind].color })}
            {field('year', 'Año', { inputMode: 'numeric', maxLength: 4, placeholder: '2016' })}
            {field('ruat', 'Número de RUAT', { autoCapitalize: 'characters', autoCorrect: false, maxLength: 30 })}
            <DateField label="Vencimiento del SOAT (opcional)" value={dates.soat} onChange={(d) => setDates((p) => ({ ...p, soat: d }))} minimumDate={startOfToday()} maximumDate={maxExpiry()} error={errors.soat} />
            <DateField label="Vencimiento de la inspección vehicular (opcional)" value={dates.inspection} onChange={(d) => setDates((p) => ({ ...p, inspection: d }))} minimumDate={startOfToday()} maximumDate={maxExpiry()} error={errors.inspection} />
            <Text variant="body14" muted>La fecha la confirma el sindicato al revisar.</Text>
          </>
        )}
        {step === 3 && (
          <>
            <Text muted>Toma cada foto con buena luz. Puedes usar la cámara o tu galería.</Text>
            {slot('car')}
            {slot('selfie')}
            {!!errors.photos && <Text color={theme.colors.danger}>{errors.photos}</Text>}
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        {!!sendError && <Text color={theme.colors.danger} accessibilityLiveRegion="polite">{sendError}</Text>}
        <Button label={last ? (sendError ? 'Reintentar envío' : 'Enviar solicitud') : 'Continuar'} onPress={next} loading={sending} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, paddingHorizontal: theme.spacing.xs },
  back: { width: theme.size.touchMin, height: theme.size.touchMin, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, paddingRight: theme.size.screenPadding, gap: theme.spacing['2xs'] },
  bars: { flexDirection: 'row', gap: theme.spacing['2xs'] },
  bar: { flex: 1, height: theme.size.handleHeight, borderRadius: theme.radii.pill, backgroundColor: theme.colors.border },
  barOn: { backgroundColor: theme.colors.primary },
  content: { padding: theme.size.screenPadding, gap: theme.spacing.md },
  group: { gap: theme.spacing.xs },
  choice: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: theme.size.touchMin, paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.input, backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border,
  },
  choiceOn: { borderColor: theme.colors.primary },
  footer: { paddingHorizontal: theme.size.screenPadding, paddingTop: theme.spacing.sm, gap: theme.spacing.xs },
  loading: { justifyContent: 'center', gap: theme.spacing.md, padding: theme.size.screenPadding },
});
