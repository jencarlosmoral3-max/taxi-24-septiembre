// Link de viaje en vivo: se crea una vez por viaje y el token vive solo en memoria (el servidor guarda únicamente su hash).
import { Alert } from 'react-native';
import { create } from 'zustand';

import { esDemo } from '@/lib/demo';
import { rideErrorMessage } from '@/lib/rideCore';
import { unwrap } from '@/lib/rides';
import { supabase } from '@/lib/supabase';

// Página pública del panel (GitHub Pages); el token va tras # para que no llegue a ningún log.
export const SHARE_BASE_URL = 'https://jencarlosmoral3-max.github.io/taxi-24-septiembre/viaje/';

const useShares = create<{ tokens: Record<string, string> }>(() => ({ tokens: {} }));
const enCurso = new Map<string, Promise<string | null>>();
const ESPERA_MS = 8000;

// Con link vivo en este dispositivo (tras reiniciar la app el botón no aparece, aunque el link siga vivo hasta que termine el viaje).
export const useSharedLink = (rideId: string | undefined) => useShares((s) => (rideId ? s.tokens[rideId] !== undefined : false));

// Devuelve el link del viaje o null si no se pudo (sin red, error, demo): quien llama manda el texto de respaldo.
export function tripLink(rideId: string): Promise<string | null> {
  if (esDemo()) return Promise.resolve(null); // en demo no se genera ningún link que parezca funcionar
  const t = useShares.getState().tokens[rideId];
  if (t) return Promise.resolve(`${SHARE_BASE_URL}#t=${t}`);
  let p = enCurso.get(rideId);
  if (!p) {
    p = Promise.race([
      unwrap(supabase.rpc('create_trip_share', { p_ride_id: rideId })).then((token) => {
        useShares.setState((s) => ({ tokens: { ...s.tokens, [rideId]: token } }));
        return `${SHARE_BASE_URL}#t=${token}`;
      }),
      new Promise<null>((r) => setTimeout(() => r(null), ESPERA_MS)),
    ])
      .catch(() => null)
      .finally(() => enCurso.delete(rideId));
    enCurso.set(rideId, p);
  }
  return p;
}

export async function stopSharing(rideId: string): Promise<void> {
  try {
    await unwrap(supabase.rpc('revoke_trip_shares', { p_ride_id: rideId }));
    useShares.setState((s) => {
      const { [rideId]: _quitado, ...resto } = s.tokens;
      return { tokens: resto };
    });
    Alert.alert('Dejaste de compartir', 'Los enlaces que enviaste ya no muestran tu viaje.');
  } catch (e) {
    Alert.alert('No se pudo dejar de compartir', rideErrorMessage(e));
  }
}
