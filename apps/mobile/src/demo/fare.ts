// Fase 1 (demo): tarifas por tipo de vehiculo y zona. Espejo del seed del backend (centavos de Bs).
// Sin imports de react-native: lo corre el check de Node (demo/__checks__/fare.check.mjs).
export type VehicleKind = 'taxi' | 'moto';
export type FareZone = 'urban' | 'intermunicipal' | 'express';
type Point = { lat: number; lng: number };

export const KIND_LABEL: Record<VehicleKind, string> = { taxi: 'Taxi', moto: 'Moto' };
export const VEHICLE_NOUN: Record<VehicleKind, { tu: string; el: string }> = { taxi: { tu: 'tu taxi', el: 'el taxi' }, moto: { tu: 'tu moto', el: 'la moto' } };
export const ZONE_LABEL: Record<FareZone, string> = { urban: 'Urbano', intermunicipal: 'Intermunicipal', express: 'Expreso aeropuerto' };
export const MAX_PASSENGERS: Record<VehicleKind, number> = { taxi: 4, moto: 1 };
export const PICKUP_FREE_M = 1000; // recogida sin recargo hasta 1 km

type Rate = { base: number; perKm: number; perMin: number; minFare: number };
const RATES: Record<VehicleKind, Record<FareZone, Rate>> = {
  taxi: {
    urban: { base: 500, perKm: 300, perMin: 50, minFare: 1000 },
    intermunicipal: { base: 800, perKm: 350, perMin: 50, minFare: 2000 },
    express: { base: 1000, perKm: 300, perMin: 50, minFare: 5000 },
  },
  moto: {
    urban: { base: 300, perKm: 100, perMin: 20, minFare: 500 },
    intermunicipal: { base: 500, perKm: 150, perMin: 20, minFare: 1000 },
    express: { base: 500, perKm: 120, perMin: 20, minFare: 2500 },
  },
};

const AIRPORT: Point = { lat: -17.6448, lng: -63.1354 }; // Viru Viru
const AIRPORT_RADIUS_KM = 2.5;
const CENTER: Point = { lat: -17.7834, lng: -63.1821 }; // Plaza 24 de Septiembre
// shortcut: radio aproximado (solo demo); el backend decide la zona con geometria real.
const URBAN_RADIUS_KM = 9;
const ASSUMED_KMH = 25;

function haversineKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function fareZone(origin: Point, dest: Point): FareZone {
  const pts = [origin, dest];
  if (pts.some((p) => haversineKm(p, AIRPORT) <= AIRPORT_RADIUS_KM)) return 'express';
  if (pts.some((p) => haversineKm(p, CENTER) > URBAN_RADIUS_KM)) return 'intermunicipal';
  return 'urban';
}

export const minFareCents = (kind: VehicleKind, zone: FareZone): number => RATES[kind][zone].minFare;

const ceilBs = (cents: number) => Math.max(0, Math.ceil(cents / 100 - 1e-9)) * 100; // max evita -0

export function quoteFareCents(kind: VehicleKind, origin: Point, dest: Point, distanceKm: number, durationMin?: number): number {
  const r = RATES[kind][fareZone(origin, dest)];
  const min = durationMin ?? (distanceKm / ASSUMED_KMH) * 60;
  return Math.max(r.minFare, ceilBs(r.base + r.perKm * distanceKm + r.perMin * min));
}

// Recargo por recoger lejos: cada km sobre PICKUP_FREE_M cuesta perKm, en Bs enteros.
export function pickupSurchargeCents(kind: VehicleKind, zone: FareZone, distanceM: number): number {
  return ceilBs((Math.max(0, distanceM - PICKUP_FREE_M) / 1000) * RATES[kind][zone].perKm);
}
