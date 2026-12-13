import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { activarDemo, esDemo } from '@/lib/demo';
import { unregisterPush } from '@/lib/push';
import { clearQrTemp, flushBeforeSignOut } from '@/lib/qr';
import { goOfflineNow, stopBackgroundLocation, useDriverLocal } from '@/lib/useDriver';
import { useRideSession } from '@/lib/useRide';
import { queryClient } from '@/lib/queryClient';
import { useAppMode, type AppMode } from '@/store/appMode';
import { draftIsForeign } from '@/lib/driverCore';
import { useDriverDraft } from '@/store/driverDraft';
import { usePendingPayments } from '@/store/pendingPayments';
import { useProfileSetup } from '@/store/profileSetup';
import { limpiarShares } from '@/lib/tripShare';
import { useTripDraft } from '@/store/tripDraft';

import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

export type SignInResult = 'ok' | 'cancelled' | 'network' | 'deleted' | 'error';

const NETWORK = /network|fetch|timeout/i;

// Canjea el `code` PKCE de una URL de retorno (vyro://auth/callback?code=...) por la sesion.
export async function exchangeFromUrl(url: string): Promise<SignInResult> {
  const { queryParams } = Linking.parse(url);
  const code = queryParams?.code;
  if (typeof code !== 'string') {
    const desc = String(queryParams?.error_description ?? queryParams?.error ?? '');
    return /banned/i.test(desc) ? 'deleted' : 'error';
  }
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (!error) return 'ok';
  if (error.code === 'user_banned') return 'deleted';
  return NETWORK.test(error.message) ? 'network' : 'error';
}

export async function signInWithGoogle(): Promise<SignInResult> {
  try {
    const redirectTo = Linking.createURL('auth/callback');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
    });
    if (error || !data.url) return error && NETWORK.test(error.message) ? 'network' : 'error';
    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return 'cancelled';
    return await exchangeFromUrl(result.url);
  } catch (e) {
    return NETWORK.test(String((e as Error)?.message)) ? 'network' : 'error';
  }
}

// Marcador persistido mientras dura la demo: guarda el modo previo y delata una demo cortada al matar la app.
const DEMO_KEY = 'vyro-demo-pendiente';

// 'sesion': hay una sesion real guardada; la demo la pisaria al salir (limpiarLocal), asi que no se entra.
export async function entrarDemo(): Promise<'ok' | 'sesion'> {
  try {
    // Con token vencido y sin red getSession() devuelve null pero la sesion sigue en AsyncStorage (clave por defecto de supabase-js: sb-<host>-auth-token).
    if ((await AsyncStorage.getAllKeys()).some((k) => /^sb-.*-auth-token$/.test(k))) return 'sesion';
  } catch {
    return 'sesion'; // sin poder leerlo no se sabe si hay sesion real: mejor no entrar
  }
  try {
    // Si ya hay marcador (demo anterior cortada sin limpiar) se conserva: guarda el modo previo real.
    if ((await AsyncStorage.getItem(DEMO_KEY)) === null) await AsyncStorage.setItem(DEMO_KEY, useAppMode.getState().mode);
  } catch {
    // sin marcador la demo funciona igual; solo no se podra limpiar si matan la app
  }
  activarDemo();
  return 'ok';
}

// Privacidad: otra cuenta en el mismo telefono no debe ver recientes ni viaje anterior.
// `modo` es el que se conserva (el elegido en el onboarding antes del login, o 'passenger').
// `conservarPendientes`: sesión caída, no cierre voluntario. El borrador del registro y los cobros declarados sin enviar sobreviven por si entra la misma cuenta;
// los cobros de otra cuenta los rechaza el servidor (confirm_payment: not_allowed, se descartan) y el borrador ajeno se borra en limpiarBorradorAjeno.
async function limpiarLocal(modo: AppMode, conservarPendientes = false) {
  useTripDraft.getState().reset();
  useProfileSetup.getState().reset();
  if (!conservarPendientes) useDriverDraft.getState().clear();
  useAppMode.getState().setMode(modo);
  useDriverLocal.getState().wipe(); // si cambiaron de modo durante goOnline, nadie desmonta DriverSync para limpiarlo
  useRideSession.setState({ dismissed: [], driverPos: null });
  clearQrTemp();
  if (!conservarPendientes) usePendingPayments.getState().wipe(); // cobros declarados sin enviar: ids de viaje de la cuenta anterior
  queryClient.clear();
  await useTripDraft.persist.clearStorage();
  await useProfileSetup.persist.clearStorage();
  if (!conservarPendientes) await useDriverDraft.persist.clearStorage();
  await useRideSession.persist.clearStorage();
  if (!conservarPendientes) await usePendingPayments.persist.clearStorage(); // el QR en pantalla vive solo en la caché de queryClient (arriba), nunca en disco
  await limpiarShares(); // tokens en memoria e indicador persistido de viaje compartido
}

async function modoGuardado(): Promise<AppMode | null> {
  const m = await AsyncStorage.getItem(DEMO_KEY).catch(() => null);
  return m === 'driver' || m === 'passenger' ? m : null;
}

// Esperar la hidratacion: si no, restauraria los datos viejos encima de la limpieza.
// Con tope de 4 s (igual que Gate): un store que no reporte hidratacion no debe colgar esto.
const hidratados = () =>
  Promise.race([
    Promise.all(
      [useAppMode, useTripDraft, useProfileSetup, useDriverDraft, useRideSession, usePendingPayments].map(
        (st) => new Promise<void>((ok) => (st.persist.hasHydrated() ? ok() : void st.persist.onFinishHydration(() => ok()))),
      ),
    ),
    new Promise<void>((ok) => setTimeout(ok, 4000)),
  ]);

// Si mataron la app en plena demo, los stores persistidos conservan datos ficticios: se limpian al arrancar.
export async function limpiarDemoPendiente() {
  if (esDemo()) return;
  const guardado = await AsyncStorage.getItem(DEMO_KEY).catch(() => null);
  if (guardado === null) return;
  await hidratados();
  if (esDemo()) return; // el usuario entro a una demo nueva mientras esperabamos
  const { data } = await supabase.auth.getSession();
  if (data.session) return; // sesion real: no se toca nada
  if (esDemo()) return; // la demo pudo empezar durante el await de getSession
  await limpiarLocal((await modoGuardado()) ?? 'passenger');
  await AsyncStorage.removeItem(DEMO_KEY).catch(() => {});
}

// Sesión caída sin pasar por signOut (refresh token revocado, SIGNED_OUT): los datos de la cuenta anterior no pasan a la siguiente.
// Un fallo de red no emite SIGNED_OUT (supabase-js conserva la sesión), así que esto no borra por quedarse sin señal.
export async function limpiarSesionCaida() {
  if (cerrando || esDemo()) return; // signOut() ya limpia por su cuenta; la demo no tiene sesión real
  await hidratados();
  if (cerrando || esDemo()) return;
  const { data } = await supabase.auth.getSession();
  if (data.session) return; // ya entró una sesión nueva durante la espera: sus datos no se tocan
  if (cerrando || esDemo()) return;
  await limpiarLocal('passenger', true);
}

// Entra una cuenta distinta a la del borrador del registro: el borrador (fotos, datos) se descarta.
export function limpiarBorradorAjeno(uid: string) {
  const d = useDriverDraft.getState();
  if (draftIsForeign(d.uid, uid)) d.clear();
}

let cerrando = false;
export async function signOut() {
  cerrando = true;
  try {
    await cerrarSesion();
  } finally {
    cerrando = false;
  }
}

async function cerrarSesion() {
  const demo = esDemo(); // la demo no tiene servidor: sin avisos de fuera de linea ni borrado de token
  if (!demo && useDriverLocal.getState().online) await goOfflineNow(); // antes de cerrar la sesion: despues el servidor ya no acepta el aviso
  await stopBackgroundLocation(); // sin sesion la tarea no podria enviar y el servicio seguiria con su aviso
  if (!demo) await unregisterPush(); // antes de cerrar la sesion: despues el servidor ya no acepta el borrado del token
  if (!demo) await flushBeforeSignOut(); // cobros declarados sin enviar: un intento antes de descartarlos (limpiarLocal los borra)
  const previo = demo ? await modoGuardado() : null;
  await supabase.auth.signOut({ scope: 'local' }); // en demo es el cierre falso: apaga la bandera
  await limpiarLocal(previo ?? 'passenger'); // en demo se restaura el modo elegido en el onboarding antes del login
  if (demo) await AsyncStorage.removeItem(DEMO_KEY).catch(() => {});
}
