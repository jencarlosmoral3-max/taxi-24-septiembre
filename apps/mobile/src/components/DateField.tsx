import { MaterialCommunityIcons } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { theme } from '@/theme/theme';

import { Button } from './Button';
import { Text } from './Text';
import { fieldStyles } from './TextField';

// dd/mm/aaaa a mano: Intl en Hermes no es fiable.
const pad = (n: number) => String(n).padStart(2, '0');
export const formatDateBo = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

type Props = {
  label: string;
  value: Date | null;
  onChange: (d: Date | null) => void;
  minimumDate: Date;
  maximumDate: Date;
  error?: string;
  placeholder?: string;
};

// Fecha elegida con el selector nativo; se ve como un TextField. Con valor, la X lo vacía.
export function DateField({ label, value, onChange, minimumDate, maximumDate, error, placeholder = 'Elegir fecha' }: Props) {
  const [open, setOpen] = useState(false);
  const [temp, setTemp] = useState<Date | null>(null); // iOS: fecha del spinner hasta tocar "Listo"
  const ios = Platform.OS === 'ios';
  // Android: el diálogo nativo se cierra al elegir. iOS: el spinner solo propone una fecha; se aplica con "Listo" y "Cancelar" la descarta.
  const onPick = (e: DateTimePickerEvent, d?: Date) => {
    if (ios) return d ? setTemp(d) : undefined;
    setOpen(false);
    if (e.type === 'set' && d) onChange(d);
  };
  return (
    <View style={fieldStyles.wrap}>
      <Text variant="body14Medium" muted>
        {label}
      </Text>
      <View style={[fieldStyles.box, !!error && { borderColor: theme.colors.danger }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}. ${value ? formatDateBo(value) : 'Sin fecha'}${error ? `. ${error}` : ''}`}
          onPress={() => { setTemp(null); setOpen(true); }}
          style={[fieldStyles.input, { justifyContent: 'center', minHeight: theme.size.touchMin }]}
        >
          <Text variant="body16" color={value ? theme.colors.text : theme.colors.textMuted}>
            {value ? formatDateBo(value) : placeholder}
          </Text>
        </Pressable>
        {!!value && (
          <Pressable accessibilityRole="button" accessibilityLabel={`Quitar ${label}`} onPress={() => onChange(null)} hitSlop={theme.spacing.xs}>
            <MaterialCommunityIcons name="close" size={theme.size.icon} color={theme.colors.textMuted} />
          </Pressable>
        )}
      </View>
      {!!error && (
        <Text variant="body14" color={theme.colors.danger} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      {open && <DateTimePicker value={temp ?? value ?? minimumDate} mode="date" display={ios ? 'spinner' : undefined} minimumDate={minimumDate} maximumDate={maximumDate} onChange={onPick} />}
      {open && ios && (
        <>
          <Button label="Listo" variant="secondary" onPress={() => { onChange(temp ?? value ?? minimumDate); setOpen(false); }} />
          <Button label="Cancelar" variant="secondary" onPress={() => setOpen(false)} />
        </>
      )}
    </View>
  );
}
