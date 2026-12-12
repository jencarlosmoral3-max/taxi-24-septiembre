// Link de viaje en vivo: se crea una vez por viaje; el token vive solo en memoria (el servidor guarda únicamente su hash).
// Lo único que se persiste es un indicador "compartido" por viaje, para poder revocar tras reiniciar la app.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { rideErrorCode, rideErrorMessage } from '@/lib/rideCore';
import { unwrap } from '@/lib/rides';
import { supabase } from '@/lib/supabase';

// Página pública del panel (GitHub Pages); el token va tras # para que no llegue a ningún log.
export const SHARE_BASE_URL = 'https://jencarlosmoral3-max.github.io/taxi-24-septiembre/viaje/';
// Páginas legales del mismo sitio: /privacidad/, /terminos/ y /eliminar-cuenta/.
export const LEGAL_BASE_URL = SHARE_BASE_URL.replace(/viaje\/$/, '');

type Shares = { tokens: Record<string, string>; shared: Record<string, true> };
const useShares = create<Shares>()(
  persist<Shares, [], [], Pick<Shares, 'shared'>>(() => ({ tokens: {}, shared: {} }), {
    name: 'trip-shares',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: (s) => ({ shared: s.shared }), // nunca el token
  }),
);
const enCurso = new Map<string, Promise<string | null>>(); // la RPC sigue viva aunque quien espera ya se haya rendido a los 3 s
let generacion = 0; // sube al limpiar: una RPC tardía de la cuenta anterior no escribe su token
const ESPERA_MS = 3000;
export const TOO_MANY_SHARES = 'too_many_shares'; // tripLink lo devuelve en lugar del link (un link real empieza por https)

// Privacidad: otra cuenta en el mismo teléfono no hereda links ni indicadores.
export async function limpiarShares() {
  generacion++;
  enCurso.clear();
  useShares.setState({ tokens: {}, shared: {} });
  await useShares.persist.clearStorage();
}

// Viaje compartido desde este dispositivo (el indicador sobrevive al reinicio; el token no).
export const useSharedLink = (rideId: string | undefined) => useShares((s) => (rideId ? s.shared[rideId] === true : false));

// Devuelve el link del viaje, TOO_MANY_SHARES o null si no se pudo (sin red, error, más de 3 s): quien llama manda el texto de respaldo.
export function tripLink(rideId: string): Promise<string | null> {
  const t = useShares.getState().tokens[rideId];
  if (t) return Promise.resolve(`${SHARE_BASE_URL}#t=${t}`);
  let p = enCurso.get(rideId);
  if (!p) {
    const gen = generacion;
    const mia: Promise<string | null> = unwrap(supabase.rpc('create_trip_share', { p_ride_id: rideId }))
      .then((token) => {
        if (gen !== generacion) return null; // cerraron sesión mientras tanto
        useShares.setState((s) => ({ tokens: { ...s.tokens, [rideId]: token }, shared: { [rideId]: true } })); // un solo viaje activo por pasajero
        return `${SHARE_BASE_URL}#t=${token}`;
      })
      .catch((e) => (gen === generacion && rideErrorCode(e) === 'too_many_shares' ? TOO_MANY_SHARES : null))
      .finally(() => {
        if (enCurso.get(rideId) === mia) enCurso.delete(rideId);
      });
    enCurso.set(rideId, mia);
    p = mia;
  }
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ESPERA_MS))]);
}

export async function stopSharing(rideId: string): Promise<void> {
  try {
    await unwrap(supabase.rpc('revoke_trip_shares', { p_ride_id: rideId }));
    useShares.setState((s) => {
      const { [rideId]: _t, ...tokens } = s.tokens;
      const { [rideId]: _s, ...shared } = s.shared;
      return { tokens, shared };
    });
    Alert.alert('Dejaste de compartir', 'Los enlaces que enviaste ya no muestran tu viaje.');
  } catch (e) {
    Alert.alert('No se pudo dejar de compartir', rideErrorMessage(e));
  }
}
