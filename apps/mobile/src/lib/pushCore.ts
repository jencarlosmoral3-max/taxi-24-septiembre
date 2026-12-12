// Lógica pura de las notificaciones push (sin React Native): a dónde lleva cada tipo y cuándo no mostrar el aviso.
export type PushKind = 'ride_requested' | 'offer_received' | 'offer_accepted' | 'ride_assigned' | 'driver_arrived' | 'ride_cancelled' | 'driver_approved' | 'driver_rejected' | 'sos' | 'ride_message';
export type PushMode = 'passenger' | 'driver';

const KINDS: PushKind[] = ['ride_requested', 'offer_received', 'offer_accepted', 'ride_assigned', 'driver_arrived', 'ride_cancelled', 'driver_approved', 'driver_rejected', 'sos', 'ride_message'];

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// El redireccionador de fase del conductor no debe sacar a un admin de la alerta SOS que acaba de abrir.
export const isSosRoute = (path: string) => path.startsWith('/sos/');

// La respuesta de arranque en frío se abre solo con la ruta ya asentada: antes, los replace de las guardas (registro, '/' -> /conductor) pisarían el push.
export const startupRouteSettled = (mode: PushMode, pathname: string): boolean =>
  !['/registro', '/login', '/onboarding', '/phone'].includes(pathname) && !(mode === 'driver' && pathname === '/');

export function parseKind(data: unknown): PushKind | null {
  const k = (data as { kind?: unknown } | null)?.kind;
  return typeof k === 'string' && (KINDS as string[]).includes(k) ? (k as PushKind) : null;
}

// Pantalla destino al tocar el aviso. Las pantallas de viaje se corrigen solas según la fase (useDriverPhaseGuard / useRide).
// null = el aviso no es del modo actual (las rutas del otro modo están protegidas): solo abre la app.
export function routeFor(kind: PushKind, mode: PushMode, data?: unknown): string | null {
  switch (kind) {
    case 'ride_requested':
      return mode === 'driver' ? '/conductor' : null;
    case 'offer_accepted':
      return mode === 'driver' ? '/conductor/recoger' : null;
    case 'offer_received':
      return mode === 'passenger' ? '/viaje/esperando' : null;
    case 'ride_assigned':
    case 'driver_arrived':
      return mode === 'passenger' ? '/viaje/en-camino' : null;
    case 'ride_cancelled':
      return mode === 'driver' ? '/conductor' : '/';
    case 'sos': {
      const id = (data as { event_id?: unknown } | null | undefined)?.event_id; // la pantalla es solo de admins (guarda en _layout y require_admin en el servidor)
      return isUuid(id) ? `/sos/${id}` : null;
    }
    case 'ride_message': {
      const from = (data as { from?: unknown } | null | undefined)?.from; // quien lo mandó: el destinatario es el otro rol
      if (from === 'driver') return mode === 'passenger' ? '/viaje/en-camino' : null;
      return from === 'passenger' && mode === 'driver' ? '/conductor/recoger' : null;
    }
    case 'driver_approved':
    case 'driver_rejected':
      return '/'; // /conductor* es ruta protegida: open() cambia a modo conductor y el index resuelve la pantalla
  }
}

// Con la app abierta, Realtime ya actualiza la pantalla: no hace falta banner si el usuario ya está en la pantalla del evento.
const SCREENS: Record<PushKind, string[]> = {
  ride_requested: ['/conductor', '/conductor/solicitud'],
  offer_accepted: ['/conductor/esperando', '/conductor/recoger'],
  offer_received: ['/viaje/esperando'],
  ride_assigned: ['/viaje/esperando', '/viaje/en-camino'],
  driver_arrived: ['/viaje/en-camino'],
  ride_cancelled: ['/viaje/esperando', '/viaje/en-camino', '/conductor/esperando', '/conductor/recoger', '/conductor/solicitud'],
  driver_approved: ['/conductor'],
  driver_rejected: ['/conductor/pendiente'],
  ride_message: [], // depende de quién lo mandó: ver MESSAGE_SCREEN
  sos: [], // un SOS se muestra siempre, también con la app abierta
};
// Un mensaje rápido solo se oculta en la pantalla de su destinatario (donde está QuickMessages): el conductor lo manda y el pasajero lo recibe en en-camino, y al revés.
const MESSAGE_SCREEN: Record<string, string> = { driver: '/viaje/en-camino', passenger: '/conductor/recoger' };
export function suppressInForeground(kind: PushKind | null, pathname: string, data?: unknown): boolean {
  if (!kind) return false;
  if (kind !== 'ride_message') return SCREENS[kind].includes(pathname);
  const from = (data as { from?: unknown } | null | undefined)?.from;
  return typeof from === 'string' && Object.hasOwn(MESSAGE_SCREEN, from) && MESSAGE_SCREEN[from] === pathname;
}

// Al tocar un aviso: si ya se está en el destino no se navega (no apilar la misma pantalla); si no, router.navigate, que no duplica pantallas de la pila.
// Un SOS con otro id es otra ruta (/sos/<id>): se abre.
export const openAction = (route: string, current: string): 'stay' | 'navigate' => (route === current ? 'stay' : 'navigate');

// Registra cada par usuario+token una sola vez (también si está en vuelo): getDevicePushTokenAsync emite el evento de token y sin esto el listener entra en bucle.
// El uid va en la clave: si entra otra cuenta con el mismo teléfono (cierre de sesión involuntario) el token se registra de nuevo.
export function createRegistrar(send: (token: string, signal: AbortSignal) => Promise<void>) {
  let ctl = new AbortController(); // reset() aborta los vuelos que sigan: un registro tardío de la cuenta anterior no puede devolverle el token tras el cierre de sesión
  let uid: string | null = null;
  let token: string | null = null;
  let flight: Promise<void> = Promise.resolve();
  const flights = new Set<Promise<void>>(); // todos los vuelos: con dos tokens distintos en curso, stop() espera ambos
  let stopped = false; // durante el cierre de sesión no se registra nada nuevo
  return {
    register(u: string, t: string): Promise<void> {
      if (stopped) return Promise.resolve();
      if (u === uid && t === token) return flight;
      uid = u;
      token = t;
      const p: Promise<void> = send(t, ctl.signal).catch((e) => {
        if (uid === u && token === t && flight === p) uid = token = null; // sin marcar como registrado: la próxima llamada reintenta
        throw e;
      });
      flight = p;
      flights.add(p);
      const done = () => void flights.delete(p);
      p.then(done, done);
      return p;
    },
    current: () => token,
    async stop() {
      stopped = true;
      ctl.abort(); // no se espera a un registro colgado: la baja entra en el tope de 3 s (el token sigue en current(), ver reset)
      await Promise.allSettled([...flights]);
    },
    reset() {
      ctl.abort();
      ctl = new AbortController();
      stopped = false;
      uid = token = null;
      flight = Promise.resolve();
      flights.clear();
    },
  };
}
