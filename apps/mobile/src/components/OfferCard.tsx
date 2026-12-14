import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { socioTag } from '@/lib/driverCore';
import { formatMoney } from '@/lib/money';
import { theme } from '@/theme/theme';

import { Button } from './Button';
import { RatingStars } from './RatingStars';
import { Text } from './Text';

type Badges = { soatValid: boolean; inspectionValid: boolean; ruatRegistered: boolean };

type Props = {
  driverName: string;
  rating: number;
  carModel: string;
  carColor: string;
  plate: string;
  unionNumber: string; // numero de socio del sindicato
  etaMin?: number; // el backend aun no calcula ETA por oferta
  priceCents: number;
  kind?: 'taxi' | 'moto';
  ownership?: 'owner' | 'hired';
  badges?: Badges;
  onAccept: () => void;
  onReject: () => void;
  disabled?: boolean;
  loading?: boolean; // aceptando esta oferta
  expiresInS?: number; // segundos que le quedan a la oferta
  compact?: boolean; // fila resumida (nombre, calificacion, precio); al tocarla se llama onSelect
  onSelect?: () => void;
  inlineAccept?: boolean; // false: "Aceptar" lo pone la pantalla en su pie fijo; la tarjeta solo deja "Rechazar"
};

// Nunca solo color: el texto dice si el dato esta vigente o falta.
function Badge({ ok, label, full, icon }: { ok: boolean; label: string; full?: string; icon?: keyof typeof MaterialCommunityIcons.glyphMap }) {
  const name = icon ?? (ok ? 'check-circle' : 'alert-circle-outline');
  const color = icon ? theme.colors.textMuted : ok ? theme.colors.success : theme.colors.primary;
  return (
    <View style={[styles.badge, !ok && !icon && styles.badgeMissing]} accessible accessibilityLabel={full ?? label}>
      <MaterialCommunityIcons name={name} size={theme.size.starDisplay} color={color} />
      <Text variant="body14" color={ok ? theme.colors.text : theme.colors.textMuted} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </View>
  );
}

const expiresText = (s: number) => `Expira en ${s} s`;

export function OfferCard(p: Props) {
  const stack = useWindowDimensions().fontScale > 1.3;
  const inline = p.inlineAccept !== false;
  if (p.compact) {
    return (
      <Pressable
        onPress={p.onSelect}
        accessibilityRole="button"
        accessibilityLabel={`Ver oferta de ${p.driverName}, ${formatMoney(p.priceCents)}${p.expiresInS !== undefined ? `. ${expiresText(p.expiresInS)}` : ''}`}
        style={styles.compact}
      >
        <View style={styles.flex}>
          <Text variant="body16Medium" numberOfLines={1}>{p.driverName}</Text>
          <Text variant="body14" muted numberOfLines={1}>
            {p.rating > 0 ? `★ ${p.rating.toFixed(1).replace('.', ',')}` : 'Nuevo'}
            {p.expiresInS !== undefined ? ` · ${expiresText(p.expiresInS)}` : ''}
          </Text>
        </View>
        <Text variant="title18" maxFontSizeMultiplier={1.3}>{formatMoney(p.priceCents)}</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text variant="title18">
            {p.driverName}
          </Text>
          <View style={styles.rating}>
            <RatingStars value={p.rating} />
            {p.rating > 0 && (
              <Text variant="body14" muted>
                {p.rating.toFixed(1).replace('.', ',')}
              </Text>
            )}
          </View>
        </View>
        <View style={styles.price}>
          <Text variant="amount32" maxFontSizeMultiplier={1.3}>{formatMoney(p.priceCents)}</Text>
          {p.expiresInS !== undefined && <Text variant="body14" muted>{expiresText(p.expiresInS)}</Text>}
        </View>
      </View>
      <View style={styles.car}>
        <MaterialCommunityIcons name={p.kind === 'moto' ? 'motorbike' : 'car'} size={theme.size.icon} color={theme.colors.textMuted} />
        <Text variant="body14" muted style={styles.flex}>
          {p.carModel} · {p.carColor} · {p.plate}
        </Text>
      </View>
      {(p.badges || p.ownership) && (
        <View style={styles.badges}>
          {p.badges && (
            <>
              <Badge ok={p.badges.soatValid} label={p.badges.soatValid ? 'SOAT' : 'Sin SOAT'} full={p.badges.soatValid ? 'SOAT vigente' : 'Sin SOAT vigente'} />
              <Badge ok={p.badges.ruatRegistered} label={p.badges.ruatRegistered ? 'RUAT' : 'Sin RUAT'} full={p.badges.ruatRegistered ? 'Registro vehicular (RUAT)' : 'Sin registro vehicular (RUAT)'} />
              <Badge ok={p.badges.inspectionValid} label={p.badges.inspectionValid ? 'Inspección' : 'Sin inspección'} />
            </>
          )}
          {p.ownership && (
            <Badge ok icon={p.ownership === 'owner' ? 'key-variant' : 'steering'} label={p.ownership === 'owner' ? 'Propietario' : 'Contratado'} full={p.ownership === 'owner' ? 'Propietario' : 'Conductor contratado'} />
          )}
        </View>
      )}
      <View style={styles.row}>
        <Text variant="body14" muted>
          {socioTag(p.unionNumber)}
        </Text>
        {p.etaMin !== undefined && <Text variant="body14Medium">{p.etaMin} min</Text>}
      </View>
      <View style={[styles.actions, stack && styles.stacked, !inline && styles.end]}>
        <Button label="Rechazar" variant={inline ? 'secondary' : 'text'} accessibilityLabel={`Rechazar oferta de ${p.driverName}`} onPress={p.onReject} disabled={p.disabled} style={inline && !stack ? styles.flex : undefined} />
        {inline && <Button label="Aceptar" variant="primary" onPress={p.onAccept} disabled={p.disabled} loading={p.loading} style={stack ? undefined : styles.flex} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.radii.card, padding: theme.spacing.md, gap: theme.spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  rating: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  car: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing['2xs'],
    paddingHorizontal: theme.spacing.xs,
    paddingVertical: theme.spacing['2xs'],
    borderRadius: theme.radii.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  price: { alignItems: 'flex-end' },
  badgeMissing: { borderColor: theme.colors.primary },
  compact: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm, minHeight: theme.size.touchMin, paddingVertical: theme.spacing.xs },
  actions: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.xs },
  end: { justifyContent: 'flex-end' },
  stacked: { flexDirection: 'column' },
  flex: { flex: 1 },
});
