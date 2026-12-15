// Marco comun de las pantallas comunes: mapa-manda sin mapa (fondo oscuro, titulo grande, una accion fija abajo).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Children, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RoundButton } from '@/components/RoundButton';
import { Text } from '@/components/Text';
import { theme } from '@/theme/theme';

type Props = { title: string; children: ReactNode; footer?: ReactNode };

// Con letra grande el cuerpo se desplaza y `footer` (la accion principal) queda fijo abajo.
export function CommonScreen({ title, children, footer }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <RoundButton icon="arrow-left" label="Volver" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text variant="title20" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={[styles.body, !footer && { paddingBottom: insets.bottom + theme.spacing.xl }]}>
        {children}
      </ScrollView>
      {!!footer && <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing.md }]}>{footer}</View>}
    </View>
  );
}

// Pantallas de un solo paso (celular, nombre): titulo grande, texto de apoyo y la accion fija abajo sobre el teclado.
export function StepScreen({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.root, { paddingTop: insets.top + theme.spacing['2xl'] }]}>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.body}>
        <Text variant="title24" accessibilityRole="header">
          {title}
        </Text>
        {!!subtitle && <Text muted>{subtitle}</Text>}
        <View style={styles.stepBody}>{children}</View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, theme.spacing.md) + theme.spacing.xs }]}>{footer}</View>
    </KeyboardAvoidingView>
  );
}

// Lista agrupada: una sola superficie, filas separadas por una linea fina (sin tarjetas dentro de tarjetas).
export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const items = Children.toArray(children);
  return (
    <View style={[styles.group, style]}>
      {items.map((c, i) => (
        <View key={i} style={i > 0 && styles.sep}>
          {c}
        </View>
      ))}
    </View>
  );
}

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

// Fila tocable de 48 dp o mas, con icono a la izquierda y flecha a la derecha.
export function ListRow({ icon, label, detail, onPress, expanded }: { icon?: IconName; label: string; detail?: string; onPress: () => void; expanded?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {!!icon && <MaterialCommunityIcons name={icon} size={theme.size.icon + 2} color={theme.colors.textMuted} />}
      <View style={styles.grow}>
        <Text variant="body16Medium">{label}</Text>
        {!!detail && (
          <Text variant="body14" muted>
            {detail}
          </Text>
        )}
      </View>
      <MaterialCommunityIcons name={expanded === undefined ? 'chevron-right' : expanded ? 'chevron-up' : 'chevron-down'} size={theme.size.icon + 2} color={theme.colors.textMuted} />
    </Pressable>
  );
}

// Campo de solo lectura: etiqueta pequena y valor.
export function Field({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.field}>
      <Text variant="body14" muted>
        {label}
      </Text>
      <Text variant={big ? 'title18' : 'body16Medium'}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.sm, paddingBottom: theme.spacing.xs, minHeight: theme.size.ctaHeight },
  title: { flex: 1 },
  scroll: { flex: 1 },
  body: { paddingHorizontal: theme.size.screenPadding, gap: theme.spacing.md, paddingTop: theme.spacing.xs },
  stepBody: { gap: theme.spacing.md, marginTop: theme.spacing.xs },
  footer: { gap: theme.spacing.xs, paddingHorizontal: theme.size.screenPadding, paddingTop: theme.spacing.sm, backgroundColor: theme.colors.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
  group: { backgroundColor: theme.colors.surface, borderRadius: theme.radii.card, overflow: 'hidden' },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
  row: { minHeight: theme.size.ctaHeight, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs },
  grow: { flex: 1 },
  pressed: { backgroundColor: theme.colors.surface2 },
  field: { gap: theme.spacing['2xs'] },
});
