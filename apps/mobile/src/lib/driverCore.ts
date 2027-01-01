// Parte pura del flujo del conductor (sin react-native): armado/lectura de la solicitud, pedidos cercanos, PIN y ganancias.
// La corre el check de Node: node --experimental-strip-types src/lib/__checks__/driverCore.check.mjs
import { KIND_LABEL, type FareZone, type VehicleKind } from './labels.ts';
import { splitByMethod, type PaymentMethod } from './qrCore.ts';
import { distanceM, type LatLng } from './rideCore.ts';

export type Ownership = 'owner' | 'hired';
export type DriverStatus = 'pending' | 'approved' | 'suspended' | 'rejected';

// Casilla de foto de la app -> document_type de la BD (8 tipos; la BD exige todos).
export const DOC_TYPE = {
  license: 'license',
  ciFront: 'ci_front',
  ciBack: 'ci_back',
  ruat: 'ruat',
  soat: 'soat',
  roseta: 'inspection',
  car: 'vehicle_photo',
  selfie: 'selfie',
} as const;
export type PhotoKey = keyof typeof DOC_TYPE;
export const PHOTO_KEYS = Object.keys(DOC_TYPE) as PhotoKey[];
// Paso del registro donde se toma cada foto (unica fuente de verdad).
export const photoStep = (k: PhotoKey) => (k === 'car' || k === 'selfie' ? 3 : 1);
const KEY_OF_TYPE = Object.fromEntries(PHOTO_KEYS.map((k) => [DOC_TYPE[k], k])) as Record<string, PhotoKey>;

// Ruta en driver-docs: debe cumplir ^<uid>/[A-Za-z0-9_-]+\.(jpg|jpeg|png|pdf)$ (politica de storage y submit_driver_application).
export const docPath = (uid: string, key: PhotoKey, id: string, ext: 'jpg' | 'png' = 'jpg') => `${uid}/${DOC_TYPE[key]}-${id}.${ext}`;

// El bucket acepta jpeg/png hasta 5 MB. mime ausente = jpeg (la camara y la galeria lo entregan asi tras comprimir); otro formato: null.
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export function photoMeta(mime: string | null | undefined): { contentType: string; ext: 'jpg' | 'png' } | null {
  const m = (mime ?? 'image/jpeg').toLowerCase();
  if (m === 'image/png') return { contentType: 'image/png', ext: 'png' };
  return m === 'image/jpeg' || m === 'image/jpg' ? { contentType: 'image/jpeg', ext: 'jpg' } : null;
}

// Error de storage -> codigo de MESSAGES. shortcut: el tope de 20 objetos lo aplica la politica RLS y sale como 403 igual que "sin permiso";
// solo se distingue si el mensaje dice cupo/quota. Si no, "sin permiso".
export function uploadErrorCode(e: unknown): string {
  const o = (e ?? {}) as { statusCode?: unknown; status?: unknown; message?: unknown; error?: unknown };
  const status = Number(o.statusCode ?? o.status);
  const text = `${String(o.message ?? '')} ${String(o.error ?? '')}`;
  if (status === 413 || /payload too large|exceeded the maximum|too large/i.test(text)) return 'photo_too_large';
  if (/quota|too many objects|object limit/i.test(text)) return 'photo_quota';
  if (status === 403 || /row-level security|unauthorized/i.test(text)) return 'photo_forbidden';
  return 'upload_failed';
}

// Tiempo que queda de una oferta segun el reloj del servidor: duracion total (expires_at - created_at) menos lo transcurrido localmente
// desde que se vio por primera vez. Inmune al desfase del reloj del telefono.
export const offerRemainingMs = (createdAt: number, expiresAt: number, seenLocal: number, nowLocal: number) =>
  Math.max(0, expiresAt - createdAt - (nowLocal - seenLocal));

// Ancla de la barra de una oferta: vigencia con la que se vio y hora de vencimiento de entonces. expiresAt se recalcula en cada lectura (cada 5 s, con algo de desfase),
// así que solo se reancla si difiere más de 2 s (el servidor renovó la vigencia); `gen` cambia entonces y reinicia la animación.
export type OfferAnchor = { expiresAt: number; totalMs: number; gen: number };
export const OFFER_REANCHOR_MS = 2000;
export const reanchorOffer = (prev: OfferAnchor | undefined, expiresAt: number, now: number): OfferAnchor =>
  prev && Math.abs(expiresAt - prev.expiresAt) <= OFFER_REANCHOR_MS ? prev : { expiresAt, totalMs: Math.max(0, expiresAt - now), gen: (prev?.gen ?? 0) + 1 };

// Hora local de vencimiento, o null si ya vencio: una oferta vencida sigue 'active' hasta el cron y no debe reaparecer como vigente.
export const offerExpiresAtLocal = (left: number, nowLocal: number): number | null => (left > 0 ? nowLocal + left : null);

export type ApplicationForm = {
  name: string; ci: string; ownership: Ownership | ''; ownerName: string;
  kind: VehicleKind; plate: string; brand: string; model: string; color: string; year: string; ruat: string;
};

// 'AAAA-MM-DD' con las partes locales de la fecha (toISOString la correria un dia por la zona horaria).
export const toYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromYmd = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : null);

// Fechas de vencimiento propuestas por el conductor (opcionales; Vyro las confirma al revisar).
export type ProposedDates = { soat?: Date | null; inspection?: Date | null };

// Carga util de submit_driver_application. paths: foto -> ruta ya subida (todas obligatorias).
export function buildApplication(f: ApplicationForm, paths: Partial<Record<PhotoKey, string>>, dates: ProposedDates = {}) {
  const documents: Record<string, string> = {};
  for (const k of PHOTO_KEYS) {
    const p = paths[k];
    if (!p) throw new Error(`missing_photo:${k}`);
    documents[DOC_TYPE[k]] = p;
  }
  return {
    full_name: f.name.trim(),
    ci_number: f.ci.trim().toUpperCase(),
    vehicle: {
      kind: f.kind,
      plate: f.plate.replace(/[\s-]/g, '').toUpperCase(),
      brand: f.brand.trim(),
      model: f.model.trim(),
      color: f.color.trim(),
      year: f.year.trim(),
      ruat: f.ruat.trim(),
      ownership: f.ownership,
      ...(f.ownership === 'hired' ? { owner_name: f.ownerName.trim() } : {}), // con propietario el backend rechaza owner_name
    },
    documents,
    ...(dates.soat ? { soat_expires_at: toYmd(dates.soat) } : {}),
    ...(dates.inspection ? { inspection_expires_at: toYmd(dates.inspection) } : {}),
  };
}

export type DriverApplication = {
  status: DriverStatus;
  rejectedReason: string | null;
  unionNumber: string;
  ci: string;
  vehicle: {
    kind: VehicleKind; plate: string; brand: string; model: string; color: string; year: number; ruat: string;
    ownership: Ownership; ownerName: string | null; soatExpiresAt: string | null; inspectionExpiresAt: string | null;
  } | null;
  documents: Partial<Record<PhotoKey, { path: string; status: 'pending' | 'approved' | 'rejected'; reason: string | null }>>;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);

// Fila de get_my_driver_application -> modelo. La lista de documentos viene del mas nuevo al mas viejo: gana el primero por tipo.
export function parseApplication(row: Obj | null | undefined): DriverApplication | null {
  if (!row) return null;
  const v = obj(row.vehicle);
  const documents: DriverApplication['documents'] = {};
  for (const d of Array.isArray(row.documents) ? row.documents : []) {
    const o = obj(d);
    const key = o && KEY_OF_TYPE[str(o.type)];
    if (!o || !key || documents[key]) continue;
    documents[key] = { path: str(o.storage_path), status: o.status as 'pending' | 'approved' | 'rejected', reason: typeof o.reason === 'string' ? o.reason : null };
  }
  return {
    status: row.status as DriverStatus,
    rejectedReason: typeof row.rejected_reason === 'string' ? row.rejected_reason : null,
    unionNumber: str(row.union_member_number),
    ci: str(row.ci_number),
    vehicle: v
      ? { kind: v.kind === 'moto' ? 'moto' : 'taxi', plate: str(v.plate), brand: str(v.brand), model: str(v.model), color: str(v.color), year: num(v.year), ruat: str(v.ruat), ownership: v.ownership === 'hired' ? 'hired' : 'owner', ownerName: typeof v.owner_name === 'string' ? v.owner_name : null, soatExpiresAt: typeof v.proposed_soat_expires_at === 'string' ? v.proposed_soat_expires_at : null, inspectionExpiresAt: typeof v.proposed_inspection_expires_at === 'string' ? v.proposed_inspection_expires_at : null }
      : null,
    documents,
  };
}

// La solicitud recién enviada como la devolverá get_my_driver_application: "pendiente" no espera la relectura (con caché viejo creería que no hay solicitud y volvería al inicio).
export function pendingApplication(f: ApplicationForm, dates: ProposedDates = {}): DriverApplication {
  const hired = f.ownership === 'hired';
  return {
    status: 'pending',
    rejectedReason: null,
    unionNumber: '', // lo asigna el servidor: llega con la relectura
    ci: f.ci.trim().toUpperCase(),
    vehicle: { kind: f.kind, plate: f.plate.replace(/[\s-]/g, '').toUpperCase(), brand: f.brand.trim(), model: f.model.trim(), color: f.color.trim(), year: num(f.year), ruat: f.ruat.trim(), ownership: hired ? 'hired' : 'owner', ownerName: hired ? f.ownerName.trim() : null, soatExpiresAt: dates.soat ? toYmd(dates.soat) : null, inspectionExpiresAt: dates.inspection ? toYmd(dates.inspection) : null },
    documents: {}, // solo se consultan los rechazados y una solicitud nueva no tiene
  };
}

// Pantalla de inicio del conductor segun la solicitud. Una fila 'pending' sin vehiculo no tiene nada que revisar: se trata como "sin solicitud".
export type ApplicationState = 'none' | 'pending' | 'rejected' | 'approved' | 'suspended';
export function applicationState(a: DriverApplication | null): ApplicationState {
  if (!a || (a.status === 'pending' && !a.vehicle)) return 'none';
  return a.status;
}

// "Moto · Conductor N.º 118"
export const socioTag = (unionNumber: string) => `Conductor N.º ${unionNumber}`;
export const driverTag = (a: DriverApplication | null) => (a?.vehicle ? [KIND_LABEL[a.vehicle.kind], a.unionNumber && socioTag(a.unionNumber)].filter(Boolean).join(' · ') : '');

export type NearbyRequest = {
  rideId: string;
  originText: string;
  destinationText: string;
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  fareCents: number;
  passengers: number;
  comment: string | null;
  distanceM: number; // del conductor al pasajero
  expiresInS: number; // segundos que quedan segun el servidor (no depende del reloj del telefono)
  kind: VehicleKind;
  zone: FareZone;
  pickupSurchargeCents: number;
};

export function parseRequest(o: Obj): NearbyRequest {
  return {
    rideId: str(o.ride_id),
    originText: str(o.origin_text) || 'Origen',
    destinationText: str(o.destination_text) || 'Destino',
    origin: { lat: num(o.origin_lat), lng: num(o.origin_lng) },
    destination: { lat: num(o.dest_lat), lng: num(o.dest_lng) },
    fareCents: num(o.offered_fare_cents),
    passengers: num(o.passenger_count) || 1,
    comment: typeof o.comment === 'string' && o.comment ? o.comment : null,
    distanceM: num(o.distance_m),
    expiresInS: num(o.expires_in_s),
    kind: o.service_kind === 'moto' ? 'moto' : 'taxi',
    zone: o.fare_zone === 'intermunicipal' || o.fare_zone === 'express' ? o.fare_zone : 'urban',
    pickupSurchargeCents: num(o.pickup_surcharge_cents),
  };
}

// start_ride responde 200 con {ok:false} ante un PIN malo: todo lo que no sea ok === true es fallo.
export type StartResult = { ok: true } | { ok: false; error: 'invalid_pin' | 'pin_locked'; attemptsLeft: number };
export function parseStartResult(v: unknown): StartResult {
  const o = obj(v);
  if (o?.ok === true) return { ok: true };
  const locked = o?.error === 'pin_locked';
  return { ok: false, error: locked ? 'pin_locked' : 'invalid_pin', attemptsLeft: locked ? 0 : Math.max(0, num(o?.attempts_left)) };
}

// Latido de ubicacion: el servidor ignora los de menos de 5 s. En viaje rapido (la ruta del pasajero lo sigue); en espera, lento.
export const locationIntervalMs = (inRide: boolean) => (inRide ? 6000 : 15000);

// Que hacer con un latido rechazado: 'offline' = rechazo definitivo (saca de linea), 'ignore' = el servidor respondio (no es la red), 'count' = suma al contador de fallos.
const FATAL = ['not_allowed', 'documents_expired', 'driver_has_no_vehicle'];
export const heartbeatFailure = (code: string | undefined, inRide: boolean): 'offline' | 'ignore' | 'count' =>
  code && FATAL.includes(code) ? (inRide ? 'ignore' : 'offline') : code === 'implausible_location' ? 'ignore' : 'count';

// Ganancias: viajes completados del conductor -> hoy y ultimos 7 dias (dia local).
export type EarnedRide = { id: string; from: string; to: string; cents: number; at: number; method?: PaymentMethod | null };
export type DayTotal = { label: string; trips: number; cents: number };

const dayStart = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const dayLabel = (n: number) => (n === 0 ? 'Hoy' : n === 1 ? 'Ayer' : `Hace ${n} días`);

export function summarizeEarnings(rides: EarnedRide[], now: number, nDays = 7) {
  const today0 = dayStart(now);
  const days: DayTotal[] = Array.from({ length: nDays }, (_, n) => ({ label: dayLabel(n), trips: 0, cents: 0 }));
  const todayRides: EarnedRide[] = [];
  for (const r of rides) {
    const n = Math.round((today0 - dayStart(r.at)) / 86_400_000);
    if (n < 0 || n >= nDays) continue;
    days[n].trips += 1;
    days[n].cents += r.cents;
    if (n === 0) todayRides.push(r);
  }
  todayRides.sort((a, b) => b.at - a.at);
  const week = days.reduce((a, d) => ({ cents: a.cents + d.cents, trips: a.trips + d.trips }), { cents: 0, trips: 0 });
  // Desglose por forma de cobro de los mismos viajes que suman `today` y `week` (sin método = "sin registrar").
  const inRange = (n: number) => rides.filter((r) => {
    const d = Math.round((today0 - dayStart(r.at)) / 86_400_000);
    return d >= 0 && d < n;
  }).map((r) => ({ cents: r.cents, method: r.method ?? null }));
  return { today: { cents: days[0].cents, trips: days[0].trips }, week, days, todayRides, todaySplit: splitByMethod(inRange(1)), weekSplit: splitByMethod(inRange(nDays)) };
}

// Tramo de la ruta ([lng, lat][]) que falta: desde el punto del trazado mas cercano a pos (sobre el segmento, no el vertice) hasta el final.
// `done` = metros de ruta ya recorridos en la lectura anterior (null = no se sabe: gana el mas cercano). Alejarse de ese avance cuesta 5 % hacia
// adelante y 6 % hacia atras: si la ruta va y vuelve por la misma calle gana la pasada que toca, y un GPS malo se corrige con la lectura siguiente.
// Tope de 40 m: tras un hueco largo sin GPS manda la calle donde esta.
export function routeAhead(geometry: [number, number][], pos: LatLng, done: number | null = null): { line: [number, number][]; done: number } {
  const kx = Math.cos((pos.lat * Math.PI) / 180); // un grado de longitud mide menos que uno de latitud
  let best = { line: geometry, done: 0 };
  let bestCost = Infinity;
  let along = 0;
  for (let i = 0; i < geometry.length - 1; i++) {
    const [a, b] = [geometry[i], geometry[i + 1]];
    const [dx, dy] = [(b[0] - a[0]) * kx, b[1] - a[1]];
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, ((pos.lng - a[0]) * kx * dx + (pos.lat - a[1]) * dy) / len2)) : 0;
    const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const len = distanceM({ lng: a[0], lat: a[1] }, { lng: b[0], lat: b[1] });
    const here = along + len * t;
    const shift = done === null ? 0 : here - done;
    const cost = distanceM(pos, { lng: at[0], lat: at[1] }) + Math.min(40, shift > 0 ? 0.05 * shift : -0.06 * shift);
    if (cost < bestCost) [best, bestCost] = [{ line: [at, ...geometry.slice(i + 1)], done: here }, cost];
    along += len;
  }
  return best;
}

// Metros desde pos por el tramo que falta (`line` de routeAhead).
export function remainingM(line: [number, number][], pos: LatLng): number {
  let sum = 0;
  let from = pos;
  for (const [lng, lat] of line) {
    sum += distanceM(from, { lng, lat });
    from = { lng, lat };
  }
  return sum;
}

// shortcut: si se reabre la app cuando la ruta vuelve a pasar a menos de 150 m de su inicio, se toma como recien empezada. Guardar el avance por viaje si pasa.
// Avance al recibir una ruta: 0 si el conductor esta al inicio (viaje recien empezado o ruta pedida desde el); si no, no se sabe (app reabierta a mitad).
export const startProgress = (geometry: [number, number][], car: LatLng): number | null =>
  geometry.length > 0 && distanceM(car, { lng: geometry[0][0], lat: geometry[0][1] }) < 150 ? 0 : null;

// Pedir otra ruta: el conductor va a mas de 150 m del trazado. La distancia minima desde el pedido anterior crece en cada uno (300, 600, 900 m…):
// por un camino que no esta en el mapa, 30 km gastan unos 14 pedidos y no la cuota del dia (100 por usuario).
export const needsReroute = (car: LatLng, line: [number, number][], askedFrom: LatLng, asked: number): boolean =>
  line.length > 0 && distanceM(car, { lng: line[0][0], lat: line[0][1] }) > 150 && distanceM(car, askedFrom) > 300 * (asked + 1);

// Borrador del registro de otra cuenta: al entrar una cuenta distinta se descarta (la misma cuenta que reentra lo conserva).
export const draftIsForeign = (draftUid: string | null | undefined, uid: string): boolean => !!draftUid && draftUid !== uid;

// Entra una cuenta tras una sesion caida: 'reset' si no es la que estaba (modo y pendientes ajenos se descartan), 'keep' si es la misma o no se sabe.
export const accountEntry = (prevUid: string | null | undefined, uid: string): 'keep' | 'reset' => (draftIsForeign(prevUid, uid) ? 'reset' : 'keep');
