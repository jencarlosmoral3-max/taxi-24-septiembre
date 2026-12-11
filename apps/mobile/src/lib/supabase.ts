import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@vyro/db-types';
import { AppState } from 'react-native';

import { clienteDemo, esDemo } from './demo';

// Tope de red: una peticion colgada (sin señal) no deja la app esperando para siempre. Subidas a Storage 120 s, delete-account 90 s y otras Edge Functions 30 s porque pueden tardar legitimamente; el resto 15 s. Realtime va por WebSocket, no pasa por fetch.
// AbortSignal.timeout / AbortSignal.any no existen en Hermes: se arma con AbortController + setTimeout y se encadena la senal del llamador.
const timeoutFor = (url: string) => (url.includes('/storage/v1/object') ? 120_000 : url.includes('/functions/v1/delete-account') ? 90_000 : url.includes('/functions/v1/') ? 30_000 : 15_000);
const fetchWithTimeout: typeof fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutFor(url));
  const outer = init?.signal;
  const onAbort = () => ctrl.abort();
  if (outer?.aborted) ctrl.abort();
  else outer?.addEventListener('abort', onAbort, { once: true });
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  });
};

// shortcut: sesion en AsyncStorage (sin cifrar), el default de la guia Expo de Supabase; SecureStore+aes-js si el riesgo de root/backup lo exige.
const real = createClient<Database>(
  process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  { auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: 'pkce' }, global: { fetch: fetchWithTimeout } },
);

// En modo demo todo va al cliente falso (datos en memoria); si no, al real. Mismo tipo: ningun llamador cambia.
// Se resuelve en cada acceso, asi activar/desactivar la demo no exige reiniciar ni recrear nada.
export const supabase = new Proxy(real, {
  get(target, prop) {
    const src = (esDemo() ? clienteDemo : target) as unknown as Record<string | symbol, unknown>;
    const v = src[prop];
    return typeof v === 'function' ? v.bind(src) : v;
  },
});

// Refresco solo con la app en primer plano (patron de la guia de Supabase para RN).
AppState.addEventListener('change', (state) => {
  if (state === 'active') real.auth.startAutoRefresh();
  else real.auth.stopAutoRefresh();
});
