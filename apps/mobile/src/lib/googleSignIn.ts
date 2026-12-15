import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { unregisterPush } from '@/lib/push';
import { clearQrTemp, flushBeforeSignOut } from '@/lib/qr';
import { goOfflineNow, stopBackgroundLocation, useDriverLocal } from '@/lib/useDriver';
import { useRideSession } from '@/lib/useRide';
import { queryClient } from '@/lib/queryClient';
import { useAppMode, type AppMode } from '@/store/appMode';
import { accountEntry, draftIsForeign } from '@/lib/driverCore';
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

// Ultima cuenta con sesion en este telefono: tras una sesion caida decide si reentra la misma (conserva modo y pendientes) u otra.
const UID_KEY = 'vyro-uid-sesion';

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

// Migración de un solo uso: un APK viejo cortado en plena demo dejó en AsyncStorage la reserva (pagos sin enviar y borrador de registro REALES),
// la marca de demo a medias y stores con datos ficticios. Se restaura lo real, se limpia lo ficticio y se borran las dos claves.
// Se puede borrar cuando ningún APK con demo siga instalado.
const DEMO_KEY = 'vyro-demo-pendiente';
const RESERVA_KEY = 'vyro-demo-reservado';
export async function migrarRestosDemo() {
  try {
    const [reserva, marca] = await Promise.all([AsyncStorage.getItem(RESERVA_KEY), AsyncStorage.getItem(DEMO_KEY)]);
    if (reserva === null && marca === null) return;
    await hidratados();
    if (reserva) {
      const r = JSON.parse(reserva) as { items?: Record<string, never>; draft?: Record<string, unknown> };
      if (r.items) usePendingPayments.getState().set(r.items);
      if (r.draft) useDriverDraft.setState(r.draft); // si era de otra cuenta, limpiarBorradorAjeno lo descarta al entrar
    }
    if (marca !== null) {
      const { data } = await supabase.auth.getSession();
      if (!data.session) await limpiarLocal(marca === 'driver' || marca === 'passenger' ? marca : 'passenger', true); // true: no borra lo recién restaurado
    }
    await AsyncStorage.multiRemove([RESERVA_KEY, DEMO_KEY]);
  } catch {
    // las claves quedan en disco: se reintenta en el próximo arranque
  }
}

// Sesión caída sin pasar por signOut (refresh token revocado, SIGNED_OUT): los datos de la cuenta anterior no pasan a la siguiente.
// Un fallo de red no emite SIGNED_OUT (supabase-js conserva la sesión), así que esto no borra por quedarse sin señal.
export async function limpiarSesionCaida() {
  if (cerrando) return; // signOut() ya limpia por su cuenta
  await hidratados();
  if (cerrando) return;
  const { data } = await supabase.auth.getSession();
  if (data.session) return; // ya entró una sesión nueva durante la espera: sus datos no se tocan
  if (cerrando) return;
  await limpiarLocal(useAppMode.getState().mode, true); // conserva el modo: si reentra la misma cuenta sigue como conductor; otra cuenta lo restablece en limpiarBorradorAjeno
}

// Entra una cuenta distinta a la del borrador del registro: el borrador (fotos, datos) se descarta.
export function limpiarBorradorAjeno(uid: string) {
  const d = useDriverDraft.getState();
  if (draftIsForeign(d.uid, uid)) d.clear();
  void recordarCuenta(uid);
}

async function recordarCuenta(uid: string) {
  try {
    await hidratados(); // el modo persistido no debe pisar este cambio al hidratar
    const previo = await AsyncStorage.getItem(UID_KEY);
    if (accountEntry(previo, uid) === 'reset') {
      useAppMode.getState().setMode('passenger');
      usePendingPayments.getState().wipe();
      useDriverDraft.getState().clear();
    }
    await AsyncStorage.setItem(UID_KEY, uid);
  } catch {
    // sin poder leerlo se conserva lo local, como antes
  }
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
  if (useDriverLocal.getState().online) await goOfflineNow(); // antes de cerrar la sesion: despues el servidor ya no acepta el aviso
  await stopBackgroundLocation(); // sin sesion la tarea no podria enviar y el servicio seguiria con su aviso
  await unregisterPush(); // antes de cerrar la sesion: despues el servidor ya no acepta el borrado del token
  await flushBeforeSignOut(); // cobros declarados sin enviar: un intento antes de descartarlos (limpiarLocal los borra)
  await supabase.auth.signOut({ scope: 'local' });
  await limpiarLocal('passenger');
  await AsyncStorage.removeItem(UID_KEY).catch(() => {}); // cierre voluntario: nada que reconocer luego
}
