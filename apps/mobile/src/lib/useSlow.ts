import { useEffect, useState } from 'react';

// true tras 12 s con `active` (carga lenta o colgada): la pantalla ofrece reintentar.
export function useSlow(active: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setSlow(true), 12_000);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [active]);
  return slow;
}
