// Lógica pura de las notificaciones push (sin React Native): a dónde lleva cada tipo y cuándo no mostrar el aviso.
export type PushKind = 'ride_requested' | 'offer_received' | 'offer_accepted' | 'ride_assigned' | 'driver_arrived' | 'ride_cancelled' | 'driver_approved' | 'driver_rejected';
export type PushMode = 'passenger' | 'driver';

const KINDS: PushKind[] = ['ride_requested', 'offer_received', 'offer_accepted', 'ride_assigned', 'driver_arrived', 'ride_cancelled', 'driver_approved', 'driver_rejected'];

export function parseKind(data: unknown): PushKind | null {
  const k = (data as { kind?: unknown } | null)?.kind;
  return typeof k === 'string' && (KINDS as string[]).includes(k) ? (k as PushKind) : null;
}

// Pantalla destino al tocar el aviso. Las pantallas de viaje se corrigen solas según la fase (useDriverPhaseGuard / useRide).
// null = el aviso no es del modo actual (las rutas del otro modo están protegidas): solo abre la app.
export function routeFor(kind: PushKind, mode: PushMode): string | null {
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
};
export const suppressInForeground = (kind: PushKind | null, pathname: string) => !!kind && SCREENS[kind].includes(pathname);
