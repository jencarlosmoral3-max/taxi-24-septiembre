import { FunctionsHttpError } from '@supabase/supabase-js';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { needsReroute, routeAhead, startProgress } from '@/lib/driverCore';
import { supabase } from '@/lib/supabase';
import type { Place } from '@/store/tripDraft';

// Caja de Bolivia; debe coincidir con inBolivia de supabase/functions/geo/lib.ts.
export const inBolivia = (b: { lat: number; lng: number }) => b.lat >= -23 && b.lat <= -9 && b.lng >= -70 && b.lng <= -57;

export type GeoPlace = Place & { id: string };

export async function geoSearch(q: string, bias: { lat: number; lng: number } | null): Promise<GeoPlace[]> {
  const { data, error } = await supabase.functions.invoke('geo', { body: { op: 'search', q, ...(bias && inBolivia(bias) ? bias : {}) } });
  if (error) throw error;
  return (data as { places: GeoPlace[] }).places;
}

export async function geoReverse(lat: number, lng: number): Promise<{ name: string; address: string }> {
  const { data, error } = await supabase.functions.invoke('geo', { body: { op: 'reverse', lat, lng } });
  if (error) throw error;
  return data as { name: string; address: string };
}

export const REVERSE_TIMEOUT_MS = 4000;
// geoReverse con tope de espera (rechaza con 'timeout'); limpia su timer al resolver.
export function geoReverseTimed(lat: number, lng: number): ReturnType<typeof geoReverse> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), REVERSE_TIMEOUT_MS);
    geoReverse(lat, lng).then(resolve, reject).finally(() => clearTimeout(t));
  });
}

export const httpStatus = (e: unknown) => (e instanceof FunctionsHttpError ? (e.context as Response).status : undefined);

type LatLng = { lat: number; lng: number };
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

// Ruta por calles (la misma llamada `route` ya cacheada en el backend): geometria [lng, lat][] (null si falta), distancia y duracion.
// Sin dato mientras carga o si falla (el llamador cae a la recta).
export type RouteInfo = { geometry: [number, number][] | null; distanceM: number | null; durationS: number | null };
export function useRoute(origin?: LatLng | null, destination?: LatLng | null) {
  const from = origin && { lat: r5(origin.lat), lng: r5(origin.lng) };
  const to = destination && { lat: r5(destination.lat), lng: r5(destination.lng) };
  return useQuery({
    queryKey: ['geo-route', from, to],
    enabled: !!from && !!to,
    staleTime: 60 * 60_000,
    retry: false, // el fallback es la recta; reintentar gasta otra cuota
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('geo', { body: { op: 'route', from, to } });
      if (error) throw error;
      const d = data as { geometry?: [number, number][]; distance_m?: number; duration_s?: number };
      return { geometry: d.geometry ?? null, distanceM: d.distance_m ?? null, durationS: d.duration_s ?? null } satisfies RouteInfo;
    },
  });
}

// Ruta que sigue el conductor: recuerda el avance y se pide de nuevo si se desvia. Mientras llega la nueva (o si falla) queda la anterior.
export function useLiveRoute(start: LatLng | null, destination: LatLng | null, car: LatLng | null) {
  const [from, setFrom] = useState({ at: start, asked: 0 }); // asked: cuantas veces se recalculo
  if (!from.at && start) setFrom({ at: start, asked: 0 });
  const q = useRoute(from.at, destination);
  const [nav, setNav] = useState<{ route: RouteInfo; geometry: [number, number][]; line: [number, number][]; done: number; at: LatLng | null } | null>(null);
  let next = nav;
  const geometry = q.data?.geometry;
  if (q.data && geometry && q.data !== nav?.route) next = { route: q.data, geometry, line: geometry, done: 0, at: null };
  if (next && car && (next.at?.lat !== car.lat || next.at.lng !== car.lng)) next = { ...next, ...routeAhead(next.geometry, car, next.at ? next.done : startProgress(next.geometry, car)), at: car };
  if (next !== nav) setNav(next);
  if (next && car && from.at && !q.isPending && needsReroute(car, next.line, from.at, from.asked)) setFrom({ at: car, asked: from.asked + 1 });
  return { ahead: next?.line ?? null, route: next?.route ?? q.data ?? null }; // sin trazado igual sirven la distancia y la duracion
}
