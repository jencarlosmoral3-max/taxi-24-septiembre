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

// Dato con icono pero sin marco: la hoja separa con espacio, no con cajas. Nunca solo color: el texto dice si está vigente.
function Fact({ ok, label, full, icon }: { ok: boolean; label: string; full: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={full}>
      <MaterialCommunityIcons name={icon} size={theme.size.starDisplay} color={ok ? theme.colors.success : theme.colors.primary} />
      <Text variant="body14" color={ok ? theme.colors.text : theme.colors.textMuted} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </View>
  );
}

// Oferta abierta dentro de la hoja del mapa: sin tarjeta; "Aceptar" lo pone la pantalla en su pie fijo.
function OpenOffer(p: Props) {
  const rating = p.rating > 0 ? p.rating.toFixed(1).replace('.', ',') : null;
  return (
    <View style={styles.open}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text variant="title18" numberOfLines={2}>{p.driverName}</Text>
          <View style={styles.rating} accessible accessibilityLabel={`${rating ? `Calificación ${rating}` : 'Conductor nuevo'}. ${p.carModel} ${p.carColor}`}>
            {rating && <MaterialCommunityIcons name="star" size={theme.size.starDisplay} color={theme.colors.primary} />}
            <Text variant="body14" muted style={styles.flex}>
              {rating ? `${rating} · ` : 'Nuevo · '}{p.carModel} {p.carColor.toLowerCase()}
            </Text>
          </View>
        </View>
        <View style={styles.price}>
          <Text variant="amount32" maxFontSizeMultiplier={1.3}>{formatMoney(p.priceCents)}</Text>
          {p.etaMin !== undefined && <Text variant="body14Medium">{p.etaMin} min</Text>}
        </View>
      </View>
      <Text variant="body14" muted accessibilityLabel={`Placa ${p.plate}. ${socioTag(p.unionNumber)}`}>
        <Text variant="body14Medium">{p.plate}</Text> · {socioTag(p.unionNumber)}
      </Text>
      {(p.badges || p.ownership) && (
        <View style={styles.badges}>
          {p.badges && (
            <>
              <Fact ok={p.badges.soatValid} icon={p.badges.soatValid ? 'check' : 'alert-outline'} label={p.badges.soatValid ? 'SOAT' : 'Sin SOAT'} full={p.badges.soatValid ? 'SOAT vigente' : 'Sin SOAT vigente'} />
              <Fact ok={p.badges.ruatRegistered} icon={p.badges.ruatRegistered ? 'check' : 'alert-outline'} label={p.badges.ruatRegistered ? 'RUAT' : 'Sin RUAT'} full={p.badges.ruatRegistered ? 'Registro vehicular (RUAT)' : 'Sin registro vehicular (RUAT)'} />
              <Fact ok={p.badges.inspectionValid} icon={p.badges.inspectionValid ? 'check' : 'alert-outline'} label={p.badges.inspectionValid ? 'Inspección' : 'Sin inspección'} full={p.badges.inspectionValid ? 'Inspección vigente' : 'Sin inspección vigente'} />
            </>
          )}
          {p.ownership && (
            <Fact ok icon={p.ownership === 'owner' ? 'key-variant' : 'steering'} label={p.ownership === 'owner' ? 'Propietario' : 'Contratado'} full={p.ownership === 'owner' ? 'Propietario' : 'Conductor contratado'} />
          )}
        </View>
      )}
      <Button label="Rechazar" variant="text" accessibilityLabel={`Rechazar oferta de ${p.driverName}`} onPress={p.onReject} disabled={p.disabled} labelColor={theme.colors.textMuted} style={styles.reject} />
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
        style={[styles.compact, !inline && styles.line]}
      >
        <View style={styles.flex}>
          <Text variant="body16Medium" numberOfLines={1}>{p.driverName}</Text>
          <Text variant="body14" muted numberOfLines={1}>
            {p.rating > 0 ? `★ ${p.rating.toFixed(1).replace('.', ',')}` : 'Nuevo'}
            {p.expiresInS !== undefined ? ` · ${expiresText(p.expiresInS)}` : ''}
          </Text>
        </View>
        <Text variant={inline ? 'title18' : 'title20'} maxFontSizeMultiplier={1.3}>{formatMoney(p.priceCents)}</Text>
      </Pressable>
    );
  }
  if (!inline) return <OpenOffer {...p} />;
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
      <View style={[styles.actions, stack && styles.stacked]}>
        <Button label="Rechazar" variant="secondary" accessibilityLabel={`Rechazar oferta de ${p.driverName}`} onPress={p.onReject} disabled={p.disabled} style={stack ? undefined : styles.flex} />
        <Button label="Aceptar" variant="primary" onPress={p.onAccept} disabled={p.disabled} loading={p.loading} style={stack ? undefined : styles.flex} />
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
  open: { gap: theme.spacing['2xs'] },
  fact: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing['2xs'] },
  reject: { alignSelf: 'flex-end', marginVertical: -(theme.size.touchMin - theme.spacing.lg) / 2, paddingHorizontal: 0 }, // 48 dp de toque que casi no suman alto
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border, minHeight: theme.size.ctaHeight },
  compact: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm, minHeight: theme.size.touchMin, paddingVertical: theme.spacing.xs },
  actions: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.xs },
  stacked: { flexDirection: 'column' },
  flex: { flex: 1 },
});
