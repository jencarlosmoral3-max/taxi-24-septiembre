import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components';
import { CommonScreen, rowStyles } from '@/components/CommonScreen';
import { DRIVER_FAQ, FAQ } from '@/lib/commonExtras';
import { openUrl, UNION_WHATSAPP } from '@/lib/driverFlow';
import { useAppMode } from '@/store/appMode';
import { theme } from '@/theme/theme';

export default function Soporte() {
  const [open, setOpen] = useState<number | null>(null);
  const faq = useAppMode((s) => s.mode) === 'driver' ? DRIVER_FAQ : FAQ;
  return (
    <CommonScreen title="Soporte">
      {UNION_WHATSAPP ? (
        <>
          <Text muted>¿Necesitas ayuda? Escríbele o llama al sindicato.</Text>
          <View style={styles.actions}>
            <Button label="WhatsApp del sindicato" onPress={() => openUrl(`https://wa.me/${UNION_WHATSAPP}`)} />
            <Button label="Llamar" variant="secondary" onPress={() => openUrl(`tel:+${UNION_WHATSAPP}`)} />
          </View>
        </>
      ) : (
        <Text muted>Pronto podrás escribir al sindicato desde aquí.</Text>
      )}
      <Text variant="title18" accessibilityRole="header" style={styles.faqTitle}>
        Preguntas frecuentes
      </Text>
      {faq.map((f, i) => {
        const expanded = open === i;
        return (
          <Pressable
            key={f.q}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setOpen(expanded ? null : i)}
            style={[rowStyles.row, styles.faq]}
          >
            <View style={styles.q}>
              <Text variant="body16Medium" style={rowStyles.grow}>
                {f.q}
              </Text>
              <MaterialCommunityIcons name={expanded ? 'chevron-up' : 'chevron-down'} size={theme.size.icon} color={theme.colors.textMuted} />
            </View>
            {expanded && (
              <Text variant="body14" muted>
                {f.a}
              </Text>
            )}
          </Pressable>
        );
      })}
    </CommonScreen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: theme.spacing.sm, marginVertical: theme.spacing.sm },
  faqTitle: { marginTop: theme.spacing.md },
  faq: { flexDirection: 'column', alignItems: 'stretch', gap: theme.spacing.xs },
  q: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
});
