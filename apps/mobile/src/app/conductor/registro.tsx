import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text, TextField } from '@/components';
import { PhotoSlot } from '@/components/driver/PhotoSlot';
import type { Ownership, VehicleKind } from '@/demo/data';
import { useDemoDriver } from '@/demo/useDemoDriver';
import { theme } from '@/theme/theme';

const TITLES = ['Tus datos', 'Documentos', 'Tu vehículo', 'Fotos finales'];
const REQUIRED = 'Obligatorio';
const MAX_YEAR = new Date().getFullYear() + 1;

type Form = {
  name: string; ci: string; member: string; ownership: Ownership | ''; ownerName: string;
  kind: VehicleKind; plate: string; brand: string; model: string; color: string; year: string; ruat: string; soat: string; inspection: string;
};
const EMPTY: Form = { name: '', ci: '', member: '', ownership: '', ownerName: '', kind: 'taxi', plate: '', brand: '', model: '', color: '', year: '', ruat: '', soat: '', inspection: '' };
// Placeholders segun el tipo de vehiculo.
const HINTS = {
  taxi: { brand: 'Toyota', model: 'Corolla', color: 'Blanco' },
  moto: { brand: 'Honda', model: 'XR150', color: 'Rojo' },
} as const;
// Valida "MM/AAAA" y que no este vencido (vale hasta fin del mes indicado).
function monthError(v: string, subject: string): string | undefined {
  if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(v)) return 'Usa el formato MM/AAAA, p. ej. 08/2027';
  const now = new Date();
  if (+v.slice(3) > now.getFullYear() + 10) return 'Revisa el año: no puede pasar de 10 años desde hoy';
  if (+v.slice(3) * 12 + +v.slice(0, 2) < now.getFullYear() * 12 + now.getMonth() + 1) return `${subject} vencido`;
}
const PHOTOS = {
  license: 'Licencia de conducir',
  ciFront: 'Carnet de identidad (anverso)',
  ciBack: 'Carnet de identidad (reverso)',
  car: 'Foto del vehículo',
  plate: 'Foto de la placa',
  selfie: 'Selfie',
  ruat: 'RUAT',
  soat: 'SOAT',
  roseta: 'Roseta de inspección',
} as const;
type PhotoKey = keyof typeof PHOTOS;

// Devuelve los errores de un paso (vacio = valido).
type Errors = Partial<Record<keyof Form | 'photos', string>>;
const STEP_PHOTOS: Partial<Record<number, PhotoKey[]>> = { 1: ['license', 'ciFront', 'ciBack', 'ruat', 'soat', 'roseta'], 3: ['car', 'plate', 'selfie'] };
function validate(step: number, f: Form, photos: Partial<Record<PhotoKey, boolean>>): Errors {
  const e: Errors = {};
  if (STEP_PHOTOS[step]?.some((k) => !photos[k])) e.photos = 'Marca todas las fotos como listas para continuar';
  const required: (keyof Form)[] = step === 0 ? ['name', 'ci', 'member', 'ownership', ...(f.ownership === 'hired' ? ['ownerName' as const] : [])] : step === 2 ? ['plate', 'brand', 'model', 'color', 'year', 'ruat', 'soat', 'inspection'] : [];
  for (const k of required) if (!f[k].trim()) e[k] = REQUIRED;
  if (step === 0 && !e.name && f.name.trim().length < 3) e.name = 'Escribe tu nombre completo';
  if (step === 0 && !e.ci && !/^\d{5,10}(-[0-9][A-Za-z])?$/.test(f.ci.trim())) e.ci = 'Solo números, con complemento opcional, p. ej. 1234567 o 1234567-1B';
  if (step === 0 && !e.member && !/^\d+$/.test(f.member.trim())) e.member = 'Solo números';
  if (step === 2) {
    if (!e.year && (!/^\d{4}$/.test(f.year) || +f.year < 1980 || +f.year > MAX_YEAR)) e.year = 'Año de 4 dígitos, p. ej. 2016';
    const soat = !e.soat && monthError(f.soat, 'Tu SOAT está');
    if (soat) e.soat = soat;
    const inspection = !e.inspection && monthError(f.inspection, 'Tu inspección vehicular está');
    if (inspection) e.inspection = inspection;
  }
  return e;
}

export default function Registro() {
  const insets = useSafeAreaInsets();
  const submit = useDemoDriver((s) => s.submitApplication);
  const [step, setStep] = useState(0);
  const [f, setF] = useState<Form>(EMPTY);
  const [tried, setTried] = useState(false);
  const [photos, setPhotos] = useState<Partial<Record<PhotoKey, boolean>>>({});
  const set = (k: keyof Form) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const errors = tried ? validate(step, f, photos) : {};
  const last = step === TITLES.length - 1;

  const back = useCallback(() => {
    if (step === 0) return false;
    setStep((s) => s - 1);
    setTried(false);
    return true;
  }, [step]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back);
    return () => sub.remove();
  }, [back]);

  const next = () => {
    if (Object.keys(validate(step, f, photos)).length) return setTried(true);
    setTried(false);
    if (last) {
      submit({ kind: f.kind, ownership: f.ownership as Ownership, ownerName: f.ownership === 'hired' ? f.ownerName.trim() : null, inspection: f.inspection, member: f.member.trim() });
      router.replace('/conductor/pendiente');
    } else setStep(step + 1);
  };
  const slot = (k: PhotoKey) => <PhotoSlot key={k} label={PHOTOS[k]} ready={!!photos[k]} onToggle={() => setPhotos((p) => ({ ...p, [k]: !p[k] }))} />;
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
            {field('name', 'Nombre completo', { autoCapitalize: 'words', textContentType: 'name' })}
            {field('ci', 'Carnet de identidad (CI)', { autoCapitalize: 'characters', autoCorrect: false, placeholder: '1234567 o 1234567-1B' })}
            {field('member', 'Nº interno / de socio del sindicato', { inputMode: 'numeric' })}
            <View accessibilityRole="radiogroup" accessibilityLabel="¿Eres propietario del vehículo o chofer?" style={styles.group}>
              <Text variant="body14Medium" muted>¿Eres propietario del vehículo o chofer?</Text>
              {choice('Propietario', 'owner', f.ownership, set('ownership'))}
              {choice('Chofer', 'hired', f.ownership, set('ownership'))}
              {!!errors.ownership && <Text variant="body14" color={theme.colors.danger} accessibilityLiveRegion="polite">{errors.ownership}</Text>}
            </View>
            {f.ownership === 'hired' && field('ownerName', 'Nombre del propietario', { autoCapitalize: 'words' })}
          </>
        )}
        {step === 1 && (
          <>
            <Text muted>En la próxima versión podrás subir las fotos reales. Por ahora toca cada recuadro para marcarla como lista.</Text>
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
            <TextField label="Placa" value={f.plate} onChangeText={(v) => set('plate')(v.toUpperCase())} error={errors.plate} autoCapitalize="characters" autoCorrect={false} />
            {field('brand', 'Marca', { autoCapitalize: 'words', placeholder: HINTS[f.kind].brand })}
            {field('model', 'Modelo', { autoCapitalize: 'words', placeholder: HINTS[f.kind].model })}
            {field('color', 'Color', { autoCapitalize: 'words', placeholder: HINTS[f.kind].color })}
            {field('year', 'Año', { inputMode: 'numeric', maxLength: 4 })}
            {field('ruat', 'Nº de RUAT', { autoCapitalize: 'characters' })}
            {field('soat', 'Vencimiento del SOAT (MM/AAAA)', { inputMode: 'numeric', placeholder: '08/2027', maxLength: 7 })}
            {field('inspection', 'Inspección vehicular vence (MM/AAAA)', { inputMode: 'numeric', placeholder: '08/2027', maxLength: 7 })}
          </>
        )}
        {step === 3 && (
          <>
            <Text muted>En la próxima versión podrás subir las fotos reales. Por ahora toca cada recuadro para marcarla como lista.</Text>
            {slot('car')}
            {slot('plate')}
            {slot('selfie')}
            {!!errors.photos && <Text color={theme.colors.danger}>{errors.photos}</Text>}
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing.md }]}>
        <Button label={last ? 'Enviar solicitud' : 'Continuar'} onPress={next} />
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
  footer: { paddingHorizontal: theme.size.screenPadding, paddingTop: theme.spacing.sm },
});
