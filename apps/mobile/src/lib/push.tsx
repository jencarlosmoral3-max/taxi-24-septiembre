// Push (FCM nativo, sin Expo Push): permiso, canal, registro del token en la base y navegación al tocar un aviso.
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router, usePathname, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useAppMode } from '@/store/appMode';
import { useSession } from './auth';
import { parseKind, routeFor, suppressInForeground } from './pushCore';
import { supabase } from './supabase';

const CHANNEL = 'pedidos'; // mismo id que android.notification.channel_id de la Edge Function push

let pathname = '/';
let registered: string | null = null;

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const hide = suppressInForeground(parseKind(n.request.content.data), pathname);
    return { shouldShowBanner: !hide, shouldShowList: !hide, shouldPlaySound: !hide, shouldSetBadge: false };
  },
});

async function register() {
  if (Platform.OS !== 'android' || !Device.isDevice) return; // iOS sin APNs configurado; emulador sin Google Play no recibe
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Pedidos y viajes',
    importance: AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
  });
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status; // Android 13+: POST_NOTIFICATIONS
  if (status !== 'granted') return;
  const t = await Notifications.getDevicePushTokenAsync(); // token FCM nativo
  if (typeof t.data !== 'string') return;
  const { error } = await supabase.rpc('register_push_token', { p_token: t.data, p_platform: 'android' });
  if (error) throw error;
  registered = t.data;
}

// Antes de cerrar sesión: este teléfono deja de recibir avisos de la cuenta. Nunca bloquea el cierre de sesión.
export async function unregisterPush() {
  try {
    // Tope de 3 s: sin red o sin Play Services el cierre de sesión no puede quedarse esperando.
    await Promise.race([
      (async () => {
        const token = registered ?? (Platform.OS === 'android' ? ((await Notifications.getDevicePushTokenAsync()).data as string) : null);
        if (token) await supabase.rpc('unregister_push_token', { p_token: token });
      })(),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]);
  } catch (e) {
    console.warn('[push] no se pudo desregistrar el token', e);
  }
  registered = null;
}

let handledId: string | null = null;
function open(r: Notifications.NotificationResponse | null | undefined) {
  if (!r || r.notification.request.identifier === handledId) return;
  handledId = r.notification.request.identifier;
  const kind = parseKind(r.notification.request.content.data);
  const route = kind && routeFor(kind, useAppMode.getState().mode);
  if (route) router.push(route as Href);
}

// Se monta cuando la app ya está lista (sesión + registro completos): ahí las rutas protegidas existen.
export function PushSync() {
  const session = useSession();
  const uid = session && !session.user.is_anonymous ? session.user.id : undefined;
  const current = usePathname();
  useEffect(() => {
    pathname = current;
  }, [current]);

  useEffect(() => {
    if (!uid) return;
    register().catch((e) => console.warn('[push] registro fallido (¿build sin GOOGLE_SERVICES_JSON?)', e));
    const refresh = Notifications.addPushTokenListener(() => register().catch(() => {}));
    return () => refresh.remove();
  }, [uid]);

  useEffect(() => {
    open(Notifications.getLastNotificationResponse()); // app abierta desde cerrada al tocar el aviso
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
  return null;
}
