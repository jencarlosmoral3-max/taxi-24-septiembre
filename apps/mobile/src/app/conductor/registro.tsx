import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Linking, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, DateField, Text, TextField } from '@/components';
import { PHOTO_LABELS, PhotoSlot } from '@/components/driver/PhotoSlot';
import { useSession } from '@/lib/auth';
import { myNameKey, useMyName } from '@/lib/profileName';
import { pruneDriverDocs, submitDriverApplication, uploadDriverDoc } from '@/lib/driver';
import { buildApplication, docPath, pendingApplication, fromYmd, MAX_PHOTO_BYTES, applicationState, photoMeta, photoStep, toYmd, type DriverApplication, type Ownership, type PhotoKey } from '@/lib/driverCore';
import type { VehicleKind } from '@/lib/labels';
import { rideErrorCode, rideErrorMessage, uuidv4 } from '@/lib/rideCore';
import { driverAppKey, useDriverApplication } from '@/lib/useDriver';
import { useSlow } from '@/lib/useSlow';
import { useDriverDraft, type DriverDraft } from '@/store/driverDraft';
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

// Draft recuperado sobre los datos del servidor. Una foto cuya uri ya no existe (cache limpiada) queda vacia con aviso.
const fileExists = (uri: string) => { try { return new File(uri).exists; } catch { return true; } };
const DRAFT_TTL_MS = 7 * 24 * 3600_000;
function withDraft(base: { form: Form; photos: Photos; dates: Dates }, d: DriverDraft, uid?: string, ignore?: boolean) {
  if (!uid || ignore || d.uid !== uid || !d.form || Date.now() - d.savedAt > DRAFT_TTL_MS) return { ...base, step: 0 };
  const photos = { ...base.photos };
  for (const [k, p] of Object.entries(d.photos)) {
    if (!(k in PHOTO_LABELS) || typeof p?.uri !== 'string') continue;
    // Si el archivo del borrador ya no existe se vuelve a lo que habia (ruta del servidor) o se pide otra foto.
    photos[k as PhotoKey] = fileExists(p.uri) ? { uri: p.uri, mime: p.mime } : (base.photos[k as PhotoKey] ?? { note: 'Vuelve a tomar esta foto' });
  }
  const form = { ...base.form };
  for (const k of Object.keys(EMPTY) as (keyof Form)[]) if (typeof d.form[k] === 'string') form[k] = d.form[k] as never;
  const step = Number.isInteger(d.step) && d.step >= 0 && d.step < TITLES.length ? d.step : 0;
  return { form, photos, dates: { soat: fromYmd(d.dates?.soat), inspection: fromYmd(d.dates?.inspection) }, step };
}

export default function Registro() {
  const router = useRouter();
  const uid = useSession()?.user.id;
  const app = useDriverApplication();
  const name = useMyName(uid);
  const insets = useSafeAreaInsets();
  const hydrated = useDriverDraft((d) => d.hydrated);
  const loadingAll = app.isPending || name.isPending || !hydrated;
  const slow = useSlow(loadingAll);
  // Con la solicitud ya enviada o aprobada, un borrador viejo no tiene sentido.
  const sent = ['pending', 'approved'].includes(applicationState(app.data ?? null));
  useEffect(() => {
    if (sent) useDriverDraft.getState().clear();
  }, [sent]);
  if (loadingAll) {
    return (
      <View style={[styles.root, styles.loading, { paddingTop: insets.top }]}>
        <ActivityIndicator color={theme.colors.primary} />
        {slow && (
          <>
            <Text muted>Esto tarda más de lo normal. Revisa tu conexión.</Text>
            <Button label="Reintentar" onPress={() => { app.refetch(); name.refetch(); }} />
          </>
        )}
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
  return <RegistroForm base={prefill(app.data, name.data ?? '')} ignoreDraft={sent} />;
}

const FIELD_ORDER = ['name', 'ci', 'member', 'ownership', 'ownerName', 'plate', 'brand', 'model', 'color', 'year', 'ruat', 'soat', 'inspection', 'photos'];

function RegistroForm({ base, ignoreDraft }: { base: { form: Form; photos: Photos; dates: Dates }; ignoreDraft: boolean }) {
  const router = useRouter();
  const uid = useSession()?.user.id;
  const { paso } = useLocalSearchParams<{ paso?: string }>();
  const [initial] = useState(() => {
    const d = withDraft(base, useDriverDraft.getState(), uid, ignoreDraft);
    const p = Number(paso);
    return Number.isInteger(p) && p >= 0 && p < TITLES.length ? { ...d, step: p } : d;
  });
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [step, setStep] = useState(initial.step);
  const [f, setF] = useState<Form>(initial.form);
  const [dates, setDates] = useState<Dates>(initial.dates);
  const [tried, setTried] = useState(false);
  const [photos, setPhotos] = useState<Photos>(initial.photos);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [failed, setFailed] = useState<Partial<Record<PhotoKey, string>>>({}); // mensaje de error por foto
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const sv = useRef<ScrollViewInstance>(null);
  const ys = useRef<Record<string, number>>({});
  const at = (k: string) => ({ onLayout: (e: { nativeEvent: { layout: { y: number } } }) => { ys.current[k] = e.nativeEvent.layout.y; } });
  const saveDraft = useDriverDraft((d) => d.save);
  // Cada paso abre desde arriba; el salto al error de otro paso corre a los 150 ms, despues de este.
  useEffect(() => sv.current?.scrollTo({ y: 0, animated: false }), [step]);
  const submitted = useRef(false);
  const mounted = useRef(false); // el borrador solo se escribe tras un cambio, no al montar
  const [sendError, setSendError] = useState<string>();
  const set = (k: keyof Form) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const all = validate(step, f, dates, photos);
  // Al salir de un campo solo se avisa de formato; "Obligatorio" aparece al pulsar Continuar.
  const errors: Errors = Object.fromEntries(Object.entries(all).filter(([k, v]) => tried || (touched[k] && v !== REQUIRED)));
  const last = step === TITLES.length - 1;

  // Persistencia del borrador: lo que se ve en el formulario sobrevive si Android mata la app.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (submitted.current || !uid) return;
    const ph: DriverDraft['photos'] = {};
    for (const [k, v] of Object.entries(photos)) if (v?.uri) ph[k] = { uri: v.uri, mime: v.mime };
    saveDraft({ uid, step, form: f, photos: ph, dates: { soat: dates.soat ? toYmd(dates.soat) : null, inspection: dates.inspection ? toYmd(dates.inspection) : null } });
  }, [uid, step, f, dates, photos, saveDraft]);

  const dirty = (Object.keys(f) as (keyof Form)[]).some((k) => f[k] !== base.form[k]) || dates.soat?.getTime() !== base.dates.soat?.getTime() || dates.inspection?.getTime() !== base.dates.inspection?.getTime() || Object.values(photos).some((p) => p?.uri);
  const exit = () => {
    if (!dirty) return router.back();
    Alert.alert('¿Salir del registro?', 'Guardamos lo que llevas para que sigas después.', [
      { text: 'Seguir aquí', style: 'cancel' },
      { text: 'Salir', onPress: () => router.back() },
    ]);
  };
  const back = useCallback(() => {
    if (sending) return true;
    if (step === 0) {
      exit();
      return true;
    }
    setStep((s) => s - 1);
    setTried(false);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- exit solo depende de `dirty`
  }, [step, sending, dirty]);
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
    const failedMsg: Partial<Record<PhotoKey, string>> = {};
    const failedCodes: string[] = [];
    try {
      const paths: Partial<Record<PhotoKey, string>> = {};
      uploaded = [];
      for (const [k, ph] of Object.entries(photos) as [PhotoKey, Photo][]) if (ph?.path) paths[k] = ph.path;
      // Los objetos de documentos rechazados o de intentos viejos cuentan para el tope de 20: se borran antes de subir.
      pruned = await pruneDriverDocs(uid, Object.values(photos).flatMap((ph) => (ph?.path ? [ph.path] : [])));
      // De 2 en 2; cada subida tiene tope de 180 s. Una que falla no frena a las demas y las ya subidas conservan su ruta.
      const queue = (Object.keys(PHOTO_LABELS) as PhotoKey[]).filter((k) => !photos[k]?.path && photos[k]?.uri);
      const total = queue.length;
      let done = 0;
      setProgress({ done, total });
      setFailed({});
      const worker = async () => {
        for (let k = queue.shift(); k; k = queue.shift()) {
          try {
            const ph = photos[k]!;
            const meta = photoMeta(ph.mime)!; // validada al elegir
            const path = docPath(uid, k, uuidv4(), meta.ext);
            await uploadDriverDoc(path, ph.uri!, meta.contentType);
            uploaded.push(k);
            setPhotos((p) => ({ ...p, [k]: { ...p[k], path } }));
            paths[k] = path;
          } catch (e) {
            failedMsg[k] = rideErrorMessage(e);
            failedCodes.push(rideErrorCode(e) ?? '');
          }
          setProgress({ done: ++done, total });
        }
      };
      await Promise.all([worker(), worker()]);
      const failedKeys = Object.keys(failedMsg) as PhotoKey[];
      if (failedKeys.length) {
        setFailed(failedMsg);
        // Las fotos fallidas pueden estar en otro paso: se vuelve al primero que las tenga.
        const there = failedKeys.some((k) => photoStep(k) === step);
        if (!there) setStep(photoStep(failedKeys[0]!));
        const where = there && last ? 'toca Reintentar envío' : 'toca Continuar para volver a enviar';
        throw new Error(
          failedCodes.includes('photo_quota') && !pruned
            ? 'No pudimos limpiar tus fotos anteriores y llegaste al máximo. Revisa tu conexión, ' + where + '.'
            : `No se pudo subir ${failedKeys.length > 1 ? `${failedKeys.length} fotos` : 'una foto'}. Corrige la que está marcada o revisa tu conexión y ${where}.`,
        );
      }
      await submitDriverApplication(buildApplication(f, paths, dates));
      submitted.current = true;
      useDriverDraft.getState().clear();
      void qc.invalidateQueries({ queryKey: myNameKey(uid) }); // el envío puede haber guardado el nombre en el perfil
      qc.setQueryData<DriverApplication | null>(driverAppKey(uid), pendingApplication(f, dates)); // "pendiente" lee el caché: sin esto, con datos viejos mostraría el formulario o volvería al inicio
      void qc.invalidateQueries({ queryKey: driverAppKey(uid) });
      router.replace('/conductor/pendiente');
    } catch (e) {
      // El servidor no ve alguna foto: se descartan las rutas de esta sesion para que el reintento las suba de nuevo.
      if (rideErrorCode(e) === 'document_not_found') setPhotos((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, uploaded.includes(k as PhotoKey) ? { uri: v?.uri, mime: v?.mime } : v])) as Photos);
      if (rideErrorCode(e) === 'invalid_vehicle_dates') setStep(2); // las fechas se editan en el paso del vehículo
      const miss = /^missing_photo:(\w+)$/.exec(String((e as Error)?.message));
      if (miss && miss[1] in PHOTO_LABELS) {
        setStep(photoStep(miss[1] as PhotoKey));
        setSendError(`Falta la foto "${PHOTO_LABELS[miss[1] as PhotoKey]}". Agrégala y vuelve a enviar.`);
      } else setSendError(Object.keys(failedMsg).length ? (e as Error).message : rideErrorMessage(e));
    } finally {
      busy.current = false;
      setSending(false);
      setProgress(undefined);
    }
  };
  const scrollToError = (errs: Errors, st: number) => {
    const first = FIELD_ORDER.find((k) => k in errs);
    const target = first === 'photos' ? STEP_PHOTOS[st]?.find((k) => !photos[k]?.uri && !photos[k]?.path) : first;
    // Si el paso cambia, los campos aun no se midieron: se espera a que se pinte.
    setTimeout(() => sv.current?.scrollTo({ y: Math.max(0, (ys.current[target ?? ''] ?? 0) - theme.spacing.md), animated: true }), st === step ? 0 : 150);
  };
  const next = () => {
    setSendError(undefined);
    const errs = validate(step, f, dates, photos);
    if (Object.keys(errs).length) {
      setTried(true);
      return scrollToError(errs, step);
    }
    setTried(false);
    if (!last) return setStep(step + 1);
    // Antes de enviar se revisan todos los pasos (un dato pudo quedar mal o vacio en uno anterior).
    for (let st = 0; st < TITLES.length - 1; st++) {
      const e = validate(st, f, dates, photos);
      if (Object.keys(e).length) {
        setStep(st);
        setTried(true);
        return scrollToError(e, st);
      }
    }
    send();
  };
  const accept = (k: PhotoKey, a: ImagePicker.ImagePickerAsset) => {
    if (a.fileSize != null && a.fileSize > MAX_PHOTO_BYTES) return Alert.alert('Foto muy pesada', rideErrorMessage({ message: 'photo_too_large' }));
    if (!photoMeta(a.mimeType)) return Alert.alert('Formato no válido', rideErrorMessage({ message: 'photo_format' }));
    setFailed((p) => ({ ...p, [k]: undefined }));
    setPhotos((p) => ({ ...p, [k]: { uri: a.uri, mime: a.mimeType ?? undefined } }));
  };
  // Si Android mata la app con la camara abierta, la foto se recupera aqui y va al slot que se estaba capturando.
  useEffect(() => {
    const draft = useDriverDraft.getState();
    const k = draft.capturing as PhotoKey | null;
    if (!k || !(k in PHOTO_LABELS) || draft.uid !== uid) return;
    ImagePicker.getPendingResultAsync()
      .then((res) => {
        const a = res && 'assets' in res && !res.canceled ? res.assets[0] : undefined;
        if (a?.uri) accept(k, a);
      })
      .catch(() => {})
      .finally(() => saveDraft({ capturing: null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar
  }, []);
  const choose = async (k: PhotoKey, source: 'camera' | 'library'): Promise<void> => {
    try {
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
      if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        return Alert.alert('Sin permiso de cámara', 'Actívalo en los ajustes del teléfono o elige la foto de tu galería.', [
          { text: 'Usar galería', onPress: () => choose(k, 'library') },
          { text: 'Abrir ajustes', onPress: () => void Linking.openSettings() },
          { text: 'Cancelar', style: 'cancel' },
        ]);
      }
      saveDraft({ capturing: k, uid });
      const res = await (source === 'camera' ? ImagePicker.launchCameraAsync(opts) : ImagePicker.launchImageLibraryAsync(opts));
      saveDraft({ capturing: null });
      const a = res.canceled ? undefined : res.assets[0];
      if (a?.uri) accept(k, a);
    } catch {
      saveDraft({ capturing: null });
      Alert.alert('No pudimos abrir la foto', 'Inténtalo de nuevo.');
    }
  };
  const pick = (k: PhotoKey): void =>
    Alert.alert(PHOTO_LABELS[k], 'Procura que se vea clara y completa.', [
      { text: 'Cámara', onPress: () => choose(k, 'camera') },
      { text: 'Galería', onPress: () => choose(k, 'library') },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  const slot = (k: PhotoKey) => {
    const ph = photos[k];
    const bad = failed[k] && ph?.uri ? failed[k] : undefined;
    const label = k === 'car' ? `Foto de${f.kind === 'moto' ? ' la moto' : 'l taxi'}` : PHOTO_LABELS[k];
    return (
      <View key={k} {...at(k)}>
        <PhotoSlot
          label={label}
          ready={!bad && (!!ph?.uri || !!ph?.path)}
          note={bad ?? (ph?.uri || ph?.path ? undefined : ph?.note)}
          disabled={sending}
          onPress={() => pick(k)}
        />
      </View>
    );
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
  const blur = (k: string) => () => setTouched((t) => ({ ...t, [k]: true }));
  const field = (k: keyof Form, label: string, extra: object = {}) => (
    <View key={k} {...at(k)}>
      <TextField label={label} value={f[k]} onChangeText={set(k)} error={errors[k]} onBlur={blur(k)} {...extra} />
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.root, { paddingTop: insets.top + theme.spacing.xs }]}>
      <View style={styles.header}>
        {step > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Paso anterior" onPress={back} style={styles.back}>
            <MaterialCommunityIcons name="arrow-left" size={theme.size.icon * 1.2} color={theme.colors.text} />
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar registro" onPress={exit} style={styles.back}>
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

      <ScrollView ref={sv} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text variant="title24" accessibilityRole="header">
          {TITLES[step]}
        </Text>
        {step === 0 && (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel="¿Qué vas a manejar?" style={styles.group}>
              <Text variant="body14Medium" muted>¿Qué vas a manejar?</Text>
              {choice('Taxi', 'taxi', f.kind, set('kind') as (v: VehicleKind) => void, 'car')}
              {choice('Moto', 'moto', f.kind, set('kind') as (v: VehicleKind) => void, 'motorbike')}
            </View>
            {field('name', 'Nombre completo', { autoCapitalize: 'words', textContentType: 'name', maxLength: 120 })}
            {field('ci', 'Carnet de identidad (CI)', { autoCapitalize: 'characters', autoCorrect: false, maxLength: 13, placeholder: '1234567 o 1234567-1B' })}
            {field('member', 'Número de socio del sindicato', { maxLength: 20, autoCapitalize: 'characters', autoCorrect: false })}
            <View accessibilityRole="radiogroup" accessibilityLabel="¿Eres propietario del vehículo o conductor contratado?" style={styles.group} {...at('ownership')}>
              <Text variant="body14Medium" muted>¿Eres propietario del vehículo o conductor contratado?</Text>
              <Text variant="body14" muted>Propietario: el vehículo es tuyo. Conductor contratado: manejas el vehículo de otra persona.</Text>
              {choice('Propietario', 'owner', f.ownership, set('ownership'))}
              {choice('Conductor contratado', 'hired', f.ownership, set('ownership'))}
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
            <View {...at('plate')}><TextField label="Placa" onBlur={blur('plate')} value={f.plate} onChangeText={(v) => set('plate')(v.toUpperCase())} error={errors.plate} autoCapitalize="characters" autoCorrect={false} maxLength={10} placeholder="1234ABC" /></View>
            {field('brand', 'Marca', { autoCapitalize: 'words', maxLength: 40, placeholder: HINTS[f.kind].brand })}
            {field('model', 'Modelo', { autoCapitalize: 'words', maxLength: 40, placeholder: HINTS[f.kind].model })}
            {field('color', 'Color', { autoCapitalize: 'words', maxLength: 40, placeholder: HINTS[f.kind].color })}
            {field('year', 'Año', { inputMode: 'numeric', maxLength: 4, placeholder: '2016' })}
            {field('ruat', 'Número de RUAT', { autoCapitalize: 'characters', autoCorrect: false, maxLength: 30 })}
            <View {...at('soat')}><DateField label="Vencimiento del SOAT (opcional)" value={dates.soat} onChange={(d) => setDates((p) => ({ ...p, soat: d }))} minimumDate={startOfToday()} maximumDate={maxExpiry()} error={errors.soat} /></View>
            <View {...at('inspection')}><DateField label="Vencimiento de la inspección vehicular (opcional)" value={dates.inspection} onChange={(d) => setDates((p) => ({ ...p, inspection: d }))} minimumDate={startOfToday()} maximumDate={maxExpiry()} error={errors.inspection} /></View>
            <Text variant="body14" muted>Si la dejas vacía, el sindicato la completa al revisar. Con la fecha vencida no podrás ponerte en línea.</Text>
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
        {sending && !!progress && progress.total > 0 && <Text muted accessibilityLiveRegion="polite">Subiendo {Math.min(progress.done + 1, progress.total)} de {progress.total}…</Text>}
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
