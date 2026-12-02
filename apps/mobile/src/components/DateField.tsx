import { MaterialCommunityIcons } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { theme } from '@/theme/theme';

import { Text } from './Text';
import { fieldStyles } from './TextField';

export const formatDateBo = (d: Date) => d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' });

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
  const onPick = (e: DateTimePickerEvent, d?: Date) => {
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
          onPress={() => setOpen(true)}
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
      {open && <DateTimePicker value={value ?? minimumDate} mode="date" minimumDate={minimumDate} maximumDate={maximumDate} onChange={onPick} />}
    </View>
  );
}
