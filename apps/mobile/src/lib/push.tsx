// Push (FCM nativo, sin Expo Push): permiso, canal, registro del token en la base y navegación al tocar un aviso.
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { useAppMode } from '@/store/appMode';
import { useIsAdmin, useSession } from './auth';
import { createRegistrar, openAction, parseKind, routeFor, startupRouteSettled, suppressInForeground } from './pushCore';
import { queryClient } from './queryClient';
import { modeSwitchGate } from './rideCore';
import { supabase } from './supabase';

const CHANNEL = 'pedidos'; // mismo id que android.notification.channel_id de la Edge Function push

let pathname = '/';
let uidNow: string | undefined; // cuenta con sesión en PushSync: el registro del token es por cuenta
const registrar = createRegistrar(async (token, signal) => {
  const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: 'android' }).abortSignal(signal);
  if (error) throw error;
});

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const hide = suppressInForeground(parseKind(n.request.content.data), pathname, n.request.content.data);
    return { shouldShowBanner: !hide, shouldShowList: !hide, shouldPlaySound: !hide, shouldSetBadge: false };
  },
});

const supported = () => Platform.OS === 'android' && Device.isDevice; // iOS sin APNs configurado; emulador sin Google Play no recibe

// Solo registra el token si el permiso ya esta concedido: pedirlo es askPushPermission (con una explicacion antes).
async function register() {
  const uid = uidNow;
  if (!supported() || !uid) return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Pedidos y viajes',
    importance: AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
  });
  if ((await Notifications.getPermissionsAsync()).status !== 'granted') return;
  const t = await Notifications.getDevicePushTokenAsync(); // token FCM nativo
  if (typeof t.data !== 'string') return;
  await registrar.register(uid, t.data);
}

// Un registro fallido se reintenta con espera creciente (y al volver a primer plano, ver PushSync); el registrador no repite el que ya salió bien.
const RETRY_MS = [15_000, 60_000, 300_000];
let retryTimer: ReturnType<typeof setTimeout> | undefined;
function registerWithRetry(attempt = 0) {
  clearTimeout(retryTimer);
  register().catch((e) => {
    console.warn('[push] registro fallido (¿build sin GOOGLE_SERVICES_JSON?)', e);
    if (attempt < RETRY_MS.length) retryTimer = setTimeout(() => registerWithRetry(attempt + 1), RETRY_MS[attempt]);
  });
}

let asked = false;
// Mientras se pide el permiso no se abre un tour encima del diálogo.
export const usePermissionPrompt = create(() => ({ asking: false }));

// Pide el permiso de avisos (Android 13+: POST_NOTIFICATIONS) tras una linea que explica el motivo, una sola vez por sesion de la app.
// El pasajero lo pide al hacer su primer viaje (choca con el aviso previo de ubicacion si se pide al abrir); el conductor lo necesita desde el inicio. Si ya esta concedido solo registra el token.
export async function askPushPermission(why: string) {
  if (!supported()) return;
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.status !== 'granted') {
      if (asked || !p.canAskAgain) return;
      asked = true;
      usePermissionPrompt.setState({ asking: true });
      try {
        await new Promise<void>((resolve) => Alert.alert('Avisos', why, [{ text: 'Continuar', onPress: () => resolve() }], { onDismiss: () => resolve() }));
        if ((await Notifications.requestPermissionsAsync()).status !== 'granted') return;
      } finally {
        usePermissionPrompt.setState({ asking: false });
      }
    }
    await register();
  } catch (e) {
    console.warn('[push] no se pudo pedir el permiso', e);
  }
}

// Antes de cerrar sesión: este teléfono deja de recibir avisos de la cuenta. Nunca bloquea el cierre de sesión.
export async function unregisterPush() {
  let timedOut = false; // vencido el tope, la parte interna no puede tocar la sesión siguiente (unregister_push_token borraría el token de la otra cuenta)
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Tope de 3 s: sin red o sin Play Services el cierre de sesión no puede quedarse esperando.
    await Promise.race([
      (async () => {
        const known = registrar.current();
        await registrar.stop(); // espera los registros en vuelo y bloquea los nuevos
        const token = registrar.current() ?? known ?? (Platform.OS === 'android' ? ((await Notifications.getDevicePushTokenAsync()).data as string) : null);
        if (token && !timedOut) await supabase.rpc('unregister_push_token', { p_token: token });
      })(),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, 3000);
      }),
    ]);
  } catch (e) {
    console.warn('[push] no se pudo desregistrar el token', e);
  } finally {
    clearTimeout(timer);
  }
  clearTimeout(retryTimer);
  registrar.reset();
}

let handledId: string | null = null;
function open(r: Notifications.NotificationResponse | null | undefined, router: ReturnType<typeof useRouter>) {
  if (!r || r.notification.request.identifier === handledId) return;
  const kind = parseKind(r.notification.request.content.data);
  const route = kind && routeFor(kind, useAppMode.getState().mode, r.notification.request.content.data);
  if (!route) return;
  handledId = r.notification.request.identifier; // solo si hay destino: un aviso sin ruta no se marca como atendido
  if (kind === 'driver_approved' || kind === 'driver_rejected') {
    const id = handledId;
    void (async () => {
      // Pasajero con viaje abierto: cambiar de modo desmontaría RideSync (PIN, avisos, SOS); se queda y cambia luego desde Perfil.
      if (useAppMode.getState().mode === 'passenger') {
        const leer = () => queryClient.getQueryData<{ status: string } | null>(['ride', uidNow]);
        // undefined = viaje nunca leído (arranque en frío): se lee antes de decidir; si sigue sin saberse no se cambia de modo.
        // fetchQuery y no refetchQueries: con la app recien abierta la consulta no tiene observadores y refetchQueries la omite. Un reintento (default del cliente) y se rinde.
        if (leer() === undefined && uidNow) {
          const uid = uidNow;
          const { fetchActiveRide, rideKey } = await import('./useRide'); // useRide importa push: import diferido para no cerrar un ciclo
          await queryClient.fetchQuery({ queryKey: rideKey(uid), queryFn: () => fetchActiveRide(uid) }).catch(() => undefined);
        }
        const viaje = leer();
        if (viaje === undefined) {
          if (handledId === id) handledId = null; // sin decidir no queda atendido: un nuevo intento puede reintentar
          return;
        }
        if (modeSwitchGate(viaje?.status, false) === 'open') return;
      }
      useAppMode.getState().setMode('driver'); // antes de navegar: sin modo conductor las rutas /conductor no existen
      router.replace('/');
    })();
  } else if (openAction(route, pathname) === 'navigate') router.navigate(route as Href); // ya en el destino: no se apila
}

// Se monta cuando la app ya está lista (sesión + registro completos): ahí las rutas protegidas existen.
export function PushSync() {
  const session = useSession();
  const uid = session && !session.user.is_anonymous ? session.user.id : undefined;
  const mode = useAppMode((s) => s.mode);
  const admin = useIsAdmin();
  const current = usePathname();
  const router = useRouter(); // contexto: el global queda sin enlazar al recrearse la actividad
  useEffect(() => {
    pathname = current;
  }, [current]);

  useEffect(() => {
    if (!uid) return;
    uidNow = uid;
    registerWithRetry();
    // El admin necesita los SOS desde el inicio (sin token no se le avisa); el conductor, las solicitudes; el pasajero los pide al hacer su primer viaje (RideSync).
    if (admin) askPushPermission('Te avisamos cuando alguien active una alerta SOS, aunque la app esté cerrada.');
    else if (mode === 'driver') askPushPermission('Te avisamos cuando haya una solicitud de viaje cerca de ti.');
    const refresh = Notifications.addPushTokenListener((t) => {
      if (supported() && typeof t.data === 'string') registrar.register(uid, t.data).catch(() => {}); // usa el token del evento: pedirlo de nuevo lo re-emite
    });
    const foreground = AppState.addEventListener('change', (s) => s === 'active' && registerWithRetry());
    return () => {
      clearTimeout(retryTimer);
      foreground.remove();
      refresh.remove();
      uidNow = undefined;
    };
  }, [uid, mode, admin]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r, router)); // con la app abierta: al instante
    return () => sub.remove();
  }, [router]);
  // App abierta desde cerrada al tocar el aviso: solo con la ruta asentada (open() es de una sola vez por aviso, ver handledId).
  useEffect(() => {
    if (startupRouteSettled(mode, current)) open(Notifications.getLastNotificationResponse(), router);
  }, [mode, current, router]);
  return null;
}
