// Envoltorios tipados de las RPC y tablas del conductor. Todo error sale como RideError (mensaje en español).
import { buildApplication, parseApplication, parseRequest, parseStartResult, uploadErrorCode, type DriverApplication, type NearbyRequest, type StartResult } from './driverCore';
import { RideError, parsePoint, type LatLng } from './rideCore';
import { unwrap } from './rides';
import { supabase } from './supabase';

type Row = Record<string, unknown>;

export async function getMyDriverApplication(): Promise<DriverApplication | null> {
  const rows = await unwrap(supabase.rpc('get_my_driver_application'));
  return parseApplication(rows[0] as Row | undefined);
}

// Sube una foto (jpeg/png) a driver-docs. El conductor solo escribe en su carpeta; el servidor la valida al enviar la solicitud.
const UPLOAD_TIMEOUT_MS = 180_000;
export async function uploadDriverDoc(path: string, uri: string, contentType: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const run = async () => {
      const body = await (await fetch(uri)).arrayBuffer();
      const { error } = await supabase.storage.from('driver-docs').upload(path, body, { contentType, upsert: false });
      // Reintento tras un envio a medias: el objeto ya esta subido, no es un fallo.
      if (error && !/already exists|duplicate/i.test(error.message)) throw error;
    };
    // shortcut: el timeout no cancela la subida en curso (puede quedar un objeto huerfano; pruneDriverDocs lo limpia al reintentar).
    await Promise.race([run(), new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), UPLOAD_TIMEOUT_MS); })]);
  } catch (e) {
    throw new RideError({ message: uploadErrorCode(e) });
  } finally {
    clearTimeout(timer);
  }
}

// Libera cupo (20 objetos por conductor): borra mis objetos de driver-docs que no estan en `keep` (rechazados o de intentos viejos).
// Un fallo aqui no frena el envio: si el cupo no alcanza, la subida falla y se reintenta.
// Devuelve false si no pudo limpiar (para explicar un photo_quota posterior).
export async function pruneDriverDocs(uid: string, keep: string[]): Promise<boolean> {
  try {
    const { data, error } = await supabase.storage.from('driver-docs').list(uid, { limit: 100 });
    if (error) return false;
    const drop = (data ?? []).map((o) => `${uid}/${o.name}`).filter((p) => !keep.includes(p));
    if (drop.length) return !(await supabase.storage.from('driver-docs').remove(drop)).error;
    return true;
  } catch {
    return false;
  }
}

export async function submitDriverApplication(p: ReturnType<typeof buildApplication>): Promise<void> {
  await unwrap(supabase.rpc('submit_driver_application', { p }));
}

export async function setDriverLocation(p: { pos: LatLng; heading?: number | null; speed?: number | null; online: boolean }): Promise<void> {
  await unwrap(
    supabase.rpc('upsert_driver_location', {
      p_lng: p.pos.lng,
      p_lat: p.pos.lat,
      p_heading: p.heading != null && p.heading >= 0 && p.heading <= 360 ? p.heading : undefined,
      p_speed: p.speed != null && p.speed >= 0 && p.speed <= 100 ? p.speed : undefined, // m/s; el servidor rechaza fuera de 0-100
      p_is_online: p.online,
    }),
  );
}

export async function getNearbyRequests(): Promise<NearbyRequest[]> {
  const rows = (await unwrap(supabase.rpc('get_nearby_requests'))) as Row[];
  return rows.map(parseRequest);
}

// Recorrido del pedido al que se ofertó: RLS deja leer un viaje con oferta propia (my_bidding_ride_ids), con las mismas columnas que ya lee el viaje asignado.
export async function getOfferedRide(rideId: string): Promise<{ origin: LatLng | null; destination: LatLng | null; originText: string; destinationText: string } | null> {
  const { data, error } = await supabase.from('rides').select('origin,destination,origin_text,destination_text').eq('id', rideId).maybeSingle();
  if (error) throw new RideError(error);
  return data ? { origin: parsePoint(data.origin), destination: parsePoint(data.destination), originText: data.origin_text || 'Recogida', destinationText: data.destination_text || 'Destino' } : null;
}

export const makeOffer = (rideId: string, priceCents: number): Promise<string> =>
  unwrap(supabase.rpc('make_offer', { p_ride_id: rideId, p_price_cents: priceCents }));

// Retira la oferta. Si el pasajero ya la aceptó el servidor responde offer_accepted: el viaje ya es del conductor.
export async function withdrawOffer(offerId: string): Promise<void> {
  await unwrap(supabase.rpc('withdraw_offer', { p_offer_id: offerId }));
}

export async function driverArrived(rideId: string): Promise<void> {
  await unwrap(supabase.rpc('driver_arrived', { p_ride_id: rideId }));
}

export async function startRide(rideId: string, pin: string): Promise<StartResult> {
  return parseStartResult(await unwrap(supabase.rpc('start_ride', { p_ride_id: rideId, p_pin: pin })));
}

export async function completeRide(rideId: string): Promise<void> {
  await unwrap(supabase.rpc('complete_ride', { p_ride_id: rideId }));
}

export async function getMyName(uid: string): Promise<string> {
  const { data, error } = await supabase.from('profiles').select('full_name').eq('id', uid).maybeSingle();
  if (error) throw new RideError(error);
  return data?.full_name ?? '';
}
