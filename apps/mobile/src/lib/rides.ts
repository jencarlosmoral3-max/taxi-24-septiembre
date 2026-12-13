// Envoltorios tipados de las RPC del pasajero. Todo error sale como RideError (mensaje en español, `code` de negocio).
import type { Enums } from '@vyro/db-types';

import { RideError, type LatLng } from './rideCore';
import { supabase } from './supabase';

export type VehicleKind = Enums<'vehicle_kind'>;
export type FareZone = Enums<'fare_zone'>;

// Los tipos generados marcan todo retorno como nullable; las RPC de tabla devuelven [] y las escalares usadas aqui nunca null.
export async function unwrap<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  let res;
  try {
    res = await p;
  } catch (e) {
    throw new RideError(e); // fetch caido: sin conexion
  }
  if (res.error) throw new RideError(res.error);
  return res.data as NonNullable<T>;
}

export type Quote = { fareCents: number; zone: FareZone; minFareCents: number };

export async function quoteFare(p: { kind: VehicleKind; origin: LatLng; destination: LatLng; distanceM: number; durationS: number }): Promise<Quote> {
  const rows = await unwrap(
    supabase.rpc('quote_fare', {
      p_kind: p.kind,
      p_origin_lng: p.origin.lng,
      p_origin_lat: p.origin.lat,
      p_dest_lng: p.destination.lng,
      p_dest_lat: p.destination.lat,
      p_distance_m: Math.round(p.distanceM),
      p_duration_s: Math.round(p.durationS),
    }),
  );
  const r = rows[0];
  if (!r) throw new RideError({ message: 'config_missing' });
  return { fareCents: r.fare_cents, zone: r.zone, minFareCents: r.min_fare_cents };
}

export type CreateRideInput = {
  kind: VehicleKind;
  origin: LatLng & { text: string };
  destination: LatLng & { text: string };
  fareCents: number;
  passengers: number;
  comment?: string;
};

export const createRide = (p: CreateRideInput): Promise<string> =>
  unwrap(
    supabase.rpc('create_ride', {
      p_origin_lng: p.origin.lng,
      p_origin_lat: p.origin.lat,
      p_dest_lng: p.destination.lng,
      p_dest_lat: p.destination.lat,
      p_origin_text: p.origin.text,
      p_dest_text: p.destination.text,
      p_offered_fare_cents: p.fareCents,
      p_passenger_count: p.passengers,
      p_comment: p.comment || undefined,
      p_service_kind: p.kind,
    }),
  );

// Insignias booleanas: la RPC nunca expone fechas ni documentos.
export type RideOffer = {
  id: string;
  priceCents: number;
  expiresAt: number; // ms epoch
  driverName: string;
  rating: number;
  ratingCount: number;
  unionNumber: string;
  kind: VehicleKind;
  ownership: 'owner' | 'hired';
  brand: string;
  model: string;
  color: string;
  plate: string;
  badges: { soatValid: boolean; inspectionValid: boolean; ruatRegistered: boolean };
};

type OfferJson = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);

const offerSeen = new Map<string, number>(); // oferta -> cuándo la vio este teléfono (reloj local)

// get_ride_offers solo trae expires_at; created_at sale de ride_offers (RLS: el pasajero lee las ofertas de su viaje). Si esa lectura falla se usa expires_at tal cual.
export async function getRideOffers(rideId: string): Promise<RideOffer[]> {
  const [rows, created] = await Promise.all([
    unwrap(supabase.rpc('get_ride_offers', { p_ride_id: rideId })) as Promise<OfferJson[]>,
    Promise.resolve(supabase.from('ride_offers').select('id,created_at').eq('ride_id', rideId)).then((r) => new Map((r.data ?? []).map((x) => [x.id, Date.parse(x.created_at)]))).catch(() => new Map<string, number>()),
  ]);
  const nowLocal = Date.now();
  // Vigencia con el reloj del servidor: (expires_at - created_at) desde que el teléfono vio la oferta; expiresAt queda en hora local. Inmune al desfase del reloj.
  const expiresLocal = (id: string, expires: number) => {
    const c = created.get(id);
    if (c === undefined || !Number.isFinite(c) || !Number.isFinite(expires)) return expires;
    const seen = offerSeen.get(id) ?? nowLocal;
    offerSeen.set(id, seen);
    if (offerSeen.size > 50) offerSeen.delete(offerSeen.keys().next().value!);
    return seen + (expires - c);
  };
  return rows.map((o) => ({
    id: str(o.offer_id),
    priceCents: num(o.price_cents),
    expiresAt: expiresLocal(str(o.offer_id), Date.parse(str(o.expires_at))),
    driverName: str(o.driver_full_name) || 'Conductor',
    rating: num(o.rating_avg),
    ratingCount: num(o.rating_count),
    unionNumber: str(o.union_member_number),
    kind: o.vehicle_kind === 'moto' ? 'moto' : 'taxi',
    ownership: o.ownership === 'hired' ? 'hired' : 'owner',
    brand: str(o.vehicle_brand),
    model: str(o.vehicle_model),
    color: str(o.vehicle_color),
    plate: str(o.vehicle_plate),
    badges: { soatValid: o.soat_valid === true, inspectionValid: o.inspection_valid === true, ruatRegistered: o.ruat_registered === true },
  }));
}

export const acceptOffer = (offerId: string): Promise<string> => unwrap(supabase.rpc('accept_offer', { p_offer_id: offerId }));

export async function cancelRide(rideId: string, reason: string): Promise<void> {
  await unwrap(supabase.rpc('cancel_ride', { p_ride_id: rideId, p_reason: reason }));
}

export async function raiseRideFare(rideId: string, fareCents: number): Promise<void> {
  await unwrap(supabase.rpc('raise_ride_fare', { p_ride_id: rideId, p_fare_cents: fareCents }));
}

export async function rateRide(rideId: string, stars: number, comment?: string): Promise<void> {
  await unwrap(supabase.rpc('rate_ride', { p_ride_id: rideId, p_stars: stars, p_comment: comment || undefined }));
}

// clientEventId: uno por pulsacion de SOS; reintentar con el mismo id no duplica la alerta.
export const triggerSos = (p: { clientEventId: string; rideId?: string; position: LatLng | null }): Promise<string> =>
  unwrap(
    supabase.rpc('trigger_sos', {
      p_lng: (p.position?.lng ?? null) as number, // null permitido por la RPC (SOS sin ubicacion); el tipo generado no lo refleja
      p_lat: (p.position?.lat ?? null) as number,
      p_client_event_id: p.clientEventId,
      p_ride_id: p.rideId,
    }),
  );

export async function getRideContact(rideId: string): Promise<{ phone: string | null; fullName: string | null } | null> {
  const rows = await unwrap(supabase.rpc('get_ride_contact', { p_ride_id: rideId }));
  const r = rows[0];
  return r ? { phone: r.phone || null, fullName: r.full_name || null } : null;
}

export const getMyRidePin = (rideId: string): Promise<string> => unwrap(supabase.rpc('get_my_ride_pin', { p_ride_id: rideId }));

// Contacto de confianza. El servidor guarda "591XXXXXXXX"; la app trabaja con los 8 digitos.
export type TrustedContact = { name: string; phone: string };

export async function getTrustedContact(): Promise<TrustedContact | null> {
  const rows = await unwrap(supabase.rpc('get_my_trusted_contact'));
  const r = rows[0];
  return r ? { name: r.name, phone: r.phone.replace(/^591/, '') } : null;
}

export async function setTrustedContact(c: TrustedContact): Promise<void> {
  await unwrap(supabase.rpc('set_my_trusted_contact', { p_name: c.name, p_phone: c.phone }));
}

export async function clearTrustedContact(): Promise<void> {
  await unwrap(supabase.rpc('clear_my_trusted_contact'));
}

// Config: long_stop_s es legible por authenticated. Si falla lanza (la consulta reintenta); el consumidor usa 300 s mientras tanto.
export async function getLongStopS(): Promise<number> {
  const { data, error } = await supabase.from('app_config').select('long_stop_s').limit(1).maybeSingle();
  if (error) throw new RideError(error);
  return data?.long_stop_s ?? 300;
}
