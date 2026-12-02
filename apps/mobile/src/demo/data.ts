// Fase 1 (demo): datos de ejemplo del lado conductor. Se borra cuando el conductor use el backend (paso siguiente).
import type { Tables } from '@vyro/db-types';

import type { Place } from '@/store/tripDraft';


export * from './fare';

export type Ownership = 'owner' | 'hired'; // propietario o chofer
export type DemoProfile = Pick<Tables<'profiles'>, 'id' | 'full_name' | 'rating_avg' | 'rating_count'>;
export type DemoRequest = Pick<Tables<'rides'>, 'id' | 'origin_text' | 'destination_text' | 'offered_fare_cents' | 'passenger_count'> & {
  passenger: DemoProfile;
  distanceKm: number; // distancia del conductor al pasajero
  pickup: Place;
  dropoff: Place;
};
export const OFFER_TTL_MS = 45_000; // app_config.offer_ttl_s

export const PLACES = {
  plaza: { name: 'Plaza 24 de Septiembre', address: 'Centro, Santa Cruz de la Sierra', lat: -17.78338, lng: -63.18211 },
  cristo: { name: 'Cristo Redentor', address: 'Av. Cristo Redentor y 2do anillo', lat: -17.7614, lng: -63.1809 },
  ventura: { name: 'Ventura Mall', address: 'Av. Banzer y 3er anillo', lat: -17.7494, lng: -63.1573 },
  equipetrol: { name: 'Equipetrol', address: 'Av. San Martín, Equipetrol', lat: -17.7653, lng: -63.1969 },
  viruViru: { name: 'Aeropuerto Viru Viru', address: 'Viru Viru, Warnes', lat: -17.6448, lng: -63.1354 },
  plan3000: { name: 'Plan 3000', address: 'Av. Che Guevara, Plan 3000', lat: -17.8242, lng: -63.1286 },
} as const satisfies Record<string, Place>;

export const DEMO_PASSENGER: DemoProfile = { id: 'demo-pasajero', full_name: 'María Fernández', rating_avg: 4.9, rating_count: 23 };

export const DEMO_REQUEST: DemoRequest = {
  id: 'demo-pedido-1',
  origin_text: PLACES.equipetrol.name,
  destination_text: PLACES.ventura.name,
  offered_fare_cents: 1800,
  passenger_count: 1,
  passenger: DEMO_PASSENGER,
  distanceKm: 0.8,
  pickup: PLACES.equipetrol,
  dropoff: PLACES.ventura,
};

// Ganancias del conductor (centavos de Bs).
export const DEMO_EARNINGS = {
  today: { cents: 18500, trips: 7 },
  week: { cents: 94000, trips: 41 },
};
