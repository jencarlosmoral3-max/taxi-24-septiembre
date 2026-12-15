import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components';
import { CommonScreen, Group, ListRow } from '@/components/CommonScreen';
import { DRIVER_FAQ, FAQ } from '@/lib/commonExtras';
import { openUrl, UNION_WHATSAPP } from '@/lib/driverFlow';
import { useAppMode } from '@/store/appMode';
import { theme } from '@/theme/theme';

export default function Soporte() {
  const [open, setOpen] = useState<number | null>(null);
  const faq = useAppMode((s) => s.mode) === 'driver' ? DRIVER_FAQ : FAQ;
  return (
    <CommonScreen
      title="Soporte"
      footer={
        UNION_WHATSAPP ? (
          <>
            <Button label="WhatsApp del sindicato" onPress={() => openUrl(`https://wa.me/${UNION_WHATSAPP}`)} />
            <Button label="Llamar al sindicato" variant="text" onPress={() => openUrl(`tel:+${UNION_WHATSAPP}`)} />
          </>
        ) : undefined
      }
    >
      <Text muted>{UNION_WHATSAPP ? '¿Necesitas ayuda? Escríbele o llama al sindicato.' : 'Pronto podrás escribir al sindicato desde aquí.'}</Text>
      <Text variant="title18" accessibilityRole="header">
        Preguntas frecuentes
      </Text>
      <Group>
        {faq.map((f, i) => {
          const expanded = open === i;
          return (
            <View key={f.q}>
              <ListRow label={f.q} expanded={expanded} onPress={() => setOpen(expanded ? null : i)} />
              {expanded && (
                <Text variant="body14" muted style={styles.answer}>
                  {f.a}
                </Text>
              )}
            </View>
          );
        })}
      </Group>
    </CommonScreen>
  );
}

const styles = StyleSheet.create({
  answer: { paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.md },
});
