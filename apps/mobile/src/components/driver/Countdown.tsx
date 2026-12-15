import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

import { Text } from '@/components/Text';
import type { TypographyVariant } from '@/theme/theme';

// Segundos restantes hasta ttlMs desde el montaje; onExpire se llama una sola vez.
// syncKey: al cambiar, la cuenta se reajusta a ttlMs (p. ej. llegaron datos nuevos del servidor).
export function useCountdown(ttlMs: number, onExpire: () => void, syncKey: unknown = null): number {
  const [state, setState] = useState(() => ({ key: syncKey, deadline: Date.now() + ttlMs }));
  // eslint-disable-next-line react-hooks/purity -- reajuste de estado durante el render, solo cuando cambia syncKey
  if (state.key !== syncKey) setState({ key: syncKey, deadline: Date.now() + ttlMs });
  const { deadline } = state;
  const [left, setLeft] = useState(Math.ceil(ttlMs / 1000));
  const expire = useRef(onExpire);
  const fired = useRef(false);
  useEffect(() => {
    expire.current = onExpire;
  }, [onExpire]);
  useEffect(() => {
    const id = setInterval(() => {
      const l = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setLeft(l);
      if (l === 0 && !fired.current) {
        fired.current = true;
        expire.current();
      }
    }, 250);
    return () => clearInterval(id);
  }, [deadline]);
  return left;
}

// Texto visible cada segundo; el lector de pantalla solo se entera en 45/30/15/10/5/0 s.
export function Countdown({ left, color, variant = 'body16Medium' }: { left: number; color?: string; variant?: TypographyVariant }) {
  const bucket = left > 15 ? Math.ceil(left / 15) * 15 : left > 10 ? 15 : left > 5 ? 10 : left > 0 ? 5 : 0;
  const label = bucket === 0 ? 'Tiempo agotado' : left === bucket ? `Quedan ${bucket} segundos` : `Quedan menos de ${bucket} segundos`;
  // iOS no tiene live regions: se anuncia a mano, solo cuando cambia el tramo.
  const lastBucket = useRef(bucket);
  useEffect(() => {
    if (Platform.OS === 'ios' && lastBucket.current !== bucket) AccessibilityInfo.announceForAccessibility(label);
    lastBucket.current = bucket;
  }, [bucket, label]);
  return (
    <Text
      variant={variant}
      color={color}
      accessibilityLiveRegion="polite"
      accessibilityLabel={label}
    >
      {left} s
    </Text>
  );
}
