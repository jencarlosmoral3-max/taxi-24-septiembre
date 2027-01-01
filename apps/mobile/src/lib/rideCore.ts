// Parte pura del flujo del pasajero (sin react-native): mapeo de errores de las RPC y utilidades de geo.
// La corre el check de Node: node --experimental-strip-types src/lib/__checks__/rideCore.check.mjs

// Mensajes de las excepciones de las RPC (supabase/migrations/*). Clave = texto del `raise exception`.
const MESSAGES: Record<string, string> = {
  fare_below_minimum: 'La tarifa es menor al mínimo del sindicato. Súbela e inténtalo de nuevo.',
  invalid_fare: 'La nueva tarifa debe ser mayor a la actual y no pasar del doble.',
  fare_raise_limit: 'Llegaste al máximo de subidas. Cancela y pide de nuevo.',
  fare_too_high: 'La tarifa es demasiado alta.',
  rate_limited: 'Pediste muchos viajes seguidos. Espera unos minutos e inténtalo de nuevo.',
  phone_required: 'Registra tu celular de contacto para pedir un viaje.',
  not_allowed: 'No tienes permiso para esta acción.',
  'not allowed': 'No tienes permiso para esta acción.',
  invalid_route: 'No podemos calcular este recorrido. Revisa que origen y destino estén a más de 100 m y que el recorrido no sea demasiado largo.',
  invalid_coordinates: 'La ubicación no es válida. Fija de nuevo el origen y el destino.',
  invalid_passenger_count: 'La cantidad de pasajeros no es válida para este tipo de vehículo.',
  invalid_vehicle_dates: 'Revisa las fechas de vencimiento del SOAT y la inspección.',
  invalid_input: 'Hay un dato que no es válido. Revísalo e inténtalo de nuevo.',
  invalid_phone: 'Ingresa un celular válido: 8 dígitos que empiecen con 6 o 7.',
  config_missing: 'La tarifa para este recorrido aún no está configurada. Inténtalo más tarde.',
  passenger_has_open_ride: 'Ya tienes un viaje en curso.',
  ride_not_open: 'Este viaje ya no está disponible.',
  ride_not_found: 'No encontramos este viaje.',
  ride_not_completed: 'El viaje aún no terminó.',
  invalid_transition: 'El viaje ya cambió de estado. Se actualizará en un momento.',
  offer_not_found: 'Esta oferta ya no existe.',
  offer_expired: 'La oferta venció. Elige otra.',
  offer_not_active: 'Esta oferta ya no está disponible.',
  offer_accepted: 'El pasajero ya aceptó tu oferta. Te llevamos al viaje.',
  driver_unavailable: 'El conductor ya no está disponible. Elige otra oferta.',
  driver_has_no_vehicle: 'El conductor no tiene un vehículo registrado. Elige otra oferta.',
  documents_expired: 'Los documentos del vehículo de este conductor están vencidos. Elige otra oferta.',
  vehicle_kind_mismatch: 'El vehículo del conductor no corresponde al tipo de servicio pedido.',
  driver_busy: 'El conductor ya tomó otro viaje. Elige otra oferta.',
  rating_window_closed: 'Ya pasó el plazo para calificar este viaje.',
  already_rated: 'Ya calificaste este viaje.',
  driver_offline: 'Estás fuera de línea. Ponte en línea para ofertar.',
  too_many_shares: 'Ya tienes demasiados enlaces activos de este viaje. Deja de compartir para cerrarlos y vuelve a compartir.',
  message_rate_limited: 'Espera unos segundos antes de mandar otro mensaje.',
  too_many_messages: 'Llegaste al máximo de mensajes para este viaje.',
  invalid_code: 'Ese mensaje no está disponible para ti.',
  too_many_offers: 'Llegaste al máximo de ofertas para este pedido.',
  implausible_location: 'Tu ubicación cambió demasiado rápido. Se actualizará en un momento.',
  invalid_name: 'Escribe tu nombre completo (3 a 120 letras).',
  invalid_ci: 'El carnet no es válido. Usa solo números, con complemento opcional, p. ej. 1234567 o 1234567-1B.',
  invalid_union_number: 'El número de socio no es válido: solo letras, números y guion, hasta 20 caracteres.',
  invalid_license: 'El número de licencia no es válido.',
  invalid_kind: 'Elige si tu vehículo es taxi o moto.',
  invalid_plate: 'La placa no es válida: de 5 a 8 letras o números.',
  invalid_vehicle: 'Revisa marca, modelo, color y RUAT del vehículo: ninguno puede ir vacío ni pasar de 40 caracteres.',
  invalid_year: 'El año del vehículo no es válido.',
  invalid_ownership: 'Indica si eres propietario o conductor contratado.',
  owner_name_required: 'Escribe el nombre del propietario del vehículo.',
  owner_name_not_allowed: 'Si eres el propietario no hace falta el nombre del propietario.',
  invalid_document_type: 'Hay un documento que no corresponde. Vuelve a elegir las fotos.',
  missing_documents: 'Faltan fotos. Agrega todas para enviar la solicitud.',
  invalid_document_path: 'Una foto no se guardó bien. Vuelve a elegirla e inténtalo de nuevo.',
  document_not_found: 'Una foto no llegó al servidor. Inténtalo de nuevo.',
  invalid_state: 'Tu solicitud ya no se puede modificar en este estado.',
  union_number_taken: 'Ese número de socio ya lo usa otro conductor.',
  plate_taken: 'Esa placa ya está registrada por otro conductor. Revísala o escribe al sindicato.',
  location_denied: 'Necesitamos tu ubicación para recibir pedidos. Actívala en los ajustes del teléfono.',
  location_unavailable: 'No pudimos obtener tu ubicación. Revisa que el GPS esté activo e inténtalo de nuevo.',
  duplicate_document: 'Esa foto ya se usó en otro documento. Elige una foto distinta para cada uno.',
  contact_phone_missing: 'No hay un teléfono disponible para llamar.',
  photo_too_large: 'La foto pesa demasiado (máx. 5 MB).',
  photo_forbidden: 'No tienes permiso para subir esta foto.',
  photo_quota: 'Llegaste al máximo de fotos guardadas. Vuelve a enviar: las anteriores se limpian solas. Si sigue igual, escribe al sindicato.',
  photo_format: 'Usa una foto JPG o PNG.',
  upload_failed: 'No pudimos subir las fotos. Revisa tu conexión e inténtalo de nuevo.',
  account_deleted: 'Esta cuenta fue eliminada.',
  active_ride: 'Tienes un viaje en curso. Termínalo o cancélalo antes de continuar.',
  phone_locked: 'Tu celular ya no se puede cambiar. Escribe al sindicato si necesitas actualizarlo.',
  name_locked: 'El sindicato verifica tu nombre con tu carnet. Para cambiarlo, escríbeles.',
  phone_locked_active_ride: 'No puedes cambiar tu celular mientras tienes un viaje en curso.',
  driver_not_found: 'No encontramos a este conductor.',
  vehicle_not_found: 'No encontramos este vehículo.',
  no_vehicle: 'Este conductor no tiene un vehículo registrado.',
  reason_required: 'Escribe el motivo para continuar.',
  sos_not_found: 'No encontramos esta alerta SOS.',
  file_not_found: 'El QR no llegó al servidor. Inténtalo de nuevo.',
  qr_too_large: 'El QR pesa más de 1 MB. Elige una captura de pantalla de tu banco.',
  qr_forbidden: 'Solo un conductor aprobado puede guardar su QR de cobro.',
  qr_quota: 'Tienes demasiadas imágenes guardadas y no pudimos limpiarlas. Revisa tu conexión e inténtalo de nuevo.',
  qr_format: 'Usa una imagen JPG o PNG.',
  qr_upload_failed: 'No pudimos guardar tu QR. Revisa tu conexión e inténtalo de nuevo.',
  qr_load_failed: 'No pudimos cargar el QR. Revisa tu conexión e inténtalo de nuevo.',
};

const NETWORK = /network request failed|failed to fetch|fetch failed/i;
// El tope de 15 s de supabase.ts aborta la peticion: es lentitud del servidor o de la cola, no necesariamente falta de internet.
const TIMEOUT = /timeout|timed out|aborted/i;
// "Ubicación de hace N min" cuando el ultimo punto del conductor tiene mas de 60 s (sin ubicacion en segundo plano); null = reciente.
export const staleMinutes = (atMs: number, now: number): number | null => (now - atMs > 60_000 ? Math.max(1, Math.floor((now - atMs) / 60_000)) : null);

export const GENERIC_ERROR = 'Algo salió mal. Inténtalo de nuevo.';
export const NETWORK_ERROR = 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
export const TIMEOUT_ERROR = 'El servidor tardó en responder. Inténtalo de nuevo.';

const messageOf = (e: unknown) => (typeof e === 'object' && e !== null && 'message' in e ? String((e as { message: unknown }).message) : '');

// Código de negocio de un error de PostgREST/RPC ({message}) o de una Error; null si no es uno conocido.
export function rideErrorCode(e: unknown): string | null {
  if (e instanceof RideError) return e.code;
  const msg = messageOf(e);
  // El match mas largo gana: 'owner_name_not_allowed' contiene 'not_allowed'.
  return Object.keys(MESSAGES).filter((k) => msg.includes(k)).sort((a, b) => b.length - a.length)[0] ?? null;
}

// Cierres del sindicato o automáticos: llegan como cancelled_driver con un código fijo en cancel_reason (el motivo libre del admin queda solo en la auditoría).
// Solo valen con cancelled_driver: en otro estado un cancel_reason con esos valores no es un cierre.
export function closeText(status: string | null | undefined, reason: string | null | undefined): string | null {
  if (status !== 'cancelled_driver') return null;
  if (reason === 'admin_closed') return 'El sindicato cerró este viaje.';
  if (reason === 'auto_closed') return 'El viaje se cerró porque nunca se finalizó.';
  return null;
}
// Etiqueta corta para el historial; null = cancelación normal.
export const closeLabel = (status: string | null | undefined, reason: string | null | undefined): string | null =>
  status !== 'cancelled_driver' ? null : reason === 'admin_closed' ? 'Cerrado por el sindicato' : reason === 'auto_closed' ? 'Cerrado sin finalizar' : null;
// Aviso al pasajero cuando su viaje abierto termina sin él; null = no hay aviso.
export const passengerEndText = (status: string | null | undefined, reason: string | null | undefined): string | null =>
  status === 'cancelled_driver' ? (closeText(status, reason) ?? 'El conductor canceló el viaje.') : status === 'expired' ? 'Nadie aceptó tu viaje a tiempo.' : null;
// Aviso al conductor cuando su viaje termina sin él (hoy solo cancelled_passenger y los cierres); su propia cancelación no avisa.
export const driverEndText = (status: string | null | undefined, reason: string | null | undefined): string | null =>
  status === 'cancelled_passenger' ? 'El pasajero canceló el viaje.' : status === 'cancelled_driver' ? closeText(status, reason) : null;

// invalid_transition solo se calla si, releído el viaje, quedó cerrado (cancelado o vencido) o en lo que el usuario pedía; si no (o si la relectura falló) se avisa.
const CLOSED_STATUS = ['cancelled_passenger', 'cancelled_driver', 'expired'];
export const conflictIsBenign = (status: string | null | undefined, wanted?: string) => !!status && (CLOSED_STATUS.includes(status) || status === wanted);

// Qué hacer tras releer por un invalid_transition: 'silent' (la pantalla se corrige sola), 'cancelled' (el viaje terminó sin el usuario: aviso de cancelación) o 'warn' (error con texto claro).
// Un viaje distinto solo es inofensivo si está abierto; cerrado o terminado el usuario volvería al inicio sin explicación.
const OPEN_STATUS = ['requested', 'assigned', 'driver_arrived', 'in_progress'];
// Pasajero que quiere pasar a modo conductor: con viaje abierto (o sin poder leerlo) se desmontaría RideSync y se perderían PIN, avisos y SOS. Uno completado pendiente de calificar no bloquea.
export const modeSwitchGate = (status: string | null | undefined, unknown: boolean): 'open' | 'unknown' | 'free' => (status && OPEN_STATUS.includes(status) ? 'open' : unknown ? 'unknown' : 'free');
export type ConflictOutcome = 'silent' | 'cancelled' | 'warn';
export function conflictOutcome(cur: { id: string; status: string; cancelReason?: string | null } | null | undefined, rideId?: string, wanted?: string, readFailed = false): ConflictOutcome {
  if (readFailed || !cur) return 'warn';
  if (driverEndText(cur.status, cur.cancelReason)) return 'cancelled';
  if (rideId && cur.id !== rideId) return OPEN_STATUS.includes(cur.status) ? 'silent' : 'cancelled';
  return conflictIsBenign(cur.status, wanted) ? 'silent' : 'warn';
}

export function rideErrorMessage(e: unknown): string {
  if (e instanceof RideError) return e.message;
  const code = rideErrorCode(e);
  if (code) return MESSAGES[code];
  const msg = messageOf(e);
  return NETWORK.test(msg) ? NETWORK_ERROR : TIMEOUT.test(msg) ? TIMEOUT_ERROR : GENERIC_ERROR;
}

// Guardar celular o nombre: aquí un 42501 es la sesión caída, no un permiso del viaje.
export const profileSaveMessage = (e: unknown): string =>
  (e as { code?: unknown } | null)?.code === '42501' ? 'Tu sesión expiró. Vuelve a iniciar sesión.' : rideErrorMessage(e);

// Error de una RPC ya traducido: `message` va listo para mostrar y `code` sirve para decidir (p. ej. refrescar ofertas).
export class RideError extends Error {
  readonly code: string | null;
  constructor(raw: unknown) {
    super(rideErrorMessage(raw));
    this.name = 'RideError';
    this.code = rideErrorCode(raw);
  }
}

export type LatLng = { lat: number; lng: number };

export function distanceM(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

// Rectangulo [oeste, sur, este, norte] para la camara. Con los puntos casi juntos (el conductor ya llego) el rectangulo mide cero, MapLibre
// sube al zoom maximo y gasta mas de 1 GB hasta que Android mata la app. El ancho minimo (~420 m) limita el zoom a ~16 sin cambiar el resto.
const MIN_SPAN_LNG = 0.004;
export function frameBounds(pts: LatLng[]): [number, number, number, number] {
  const lngs = pts.map((p) => p.lng);
  const lats = pts.map((p) => p.lat);
  const [w, e] = [Math.min(...lngs), Math.max(...lngs)];
  const grow = Math.max(0, MIN_SPAN_LNG - (e - w)) / 2;
  return [w - grow, Math.min(...lats), e + grow, Math.max(...lats)];
}

// Rehacer el encuadre de conductor + recogida: el conductor se salio del cuadro (5 % de tolerancia, menos que el margen de la camara) o ya hizo
// la mitad del camino y conviene acercar.
export function needsReframe(car: LatLng, framed: LatLng, at: LatLng): boolean {
  const [w, s, e, n] = frameBounds([at, framed]);
  const tol = 0.05 * Math.max(e - w, n - s);
  return car.lng < w - tol || car.lng > e + tol || car.lat < s - tol || car.lat > n + tol || distanceM(car, at) < distanceM(framed, at) / 2;
}

// Al soltar el mapa tras un gesto: el origen sigue valido solo si el centro casi no se movio (ruido del GPS); si no, se vuelve a resolver.
export const NEAR_M = 25;
// Sin centro final conocido (gesto cortado por foco, recarga o Centrar) el origen anterior no vale: nunca se restaura a ciegas.
export function originAfterGesture<T extends LatLng>(prev: T | null, center: LatLng | null): T | null {
  return prev && center && distanceM(prev, center) < NEAR_M ? prev : null;
}

// Al recuperar el foco tras un gesto cortado: el punto de recogida pasa al centro real del mapa si este ya no coincide con el actual.
export function pickupAfterRefocus(cut: boolean, pickup: LatLng | null, center: LatLng | null): LatLng | null {
  return cut && center && (!pickup || distanceM(pickup, center) >= NEAR_M) ? center : null;
}

// Un DidChange cierra el gesto si hay uno pendiente o trae userInteraction: el nativo marca como programatico (sin userInteraction) el
// easeTo que interrumpe la inercia, así que exigir el dato dejaba el gesto abierto para siempre.
export function closesGesture(pending: boolean, userInteraction: boolean): boolean {
  return pending || userInteraction;
}

// PostgREST devuelve `geography` como GeoJSON o como EWKB en hex segun la version; se aceptan ambos. shortcut: solo Point.
export function parsePoint(v: unknown): LatLng | null {
  if (v && typeof v === 'object' && (v as { type?: string }).type === 'Point') {
    const c = (v as { coordinates?: unknown }).coordinates;
    return Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number' ? { lng: c[0], lat: c[1] } : null;
  }
  if (typeof v !== 'string' || !/^([0-9a-f]{2})+$/i.test(v)) return null;
  const b = new Uint8Array(v.match(/../g)!.map((h) => parseInt(h, 16)));
  if (b.length < 21) return null;
  const dv = new DataView(b.buffer);
  const le = b[0] === 1;
  const type = dv.getUint32(1, le);
  if ((type & 0xff) !== 1) return null;
  const off = 5 + (type & 0x20000000 ? 4 : 0);
  if (b.length < off + 16) return null;
  return { lng: dv.getFloat64(off, le), lat: dv.getFloat64(off + 8, le) };
}

// Ancla de "parada larga": se mueve cuando la posicion se aleja mas de moveM del ancla; si no, conserva su hora.
export type StopAnchor = { pos: LatLng; at: number };
export function nextAnchor(anchor: StopAnchor | null, pos: LatLng, now: number, moveM = 30): StopAnchor {
  return anchor && distanceM(anchor.pos, pos) <= moveM ? anchor : { pos, at: now };
}
export const stoppedLongEnough = (anchor: StopAnchor | null, now: number, longStopS: number) => !!anchor && now - anchor.at >= longStopS * 1000;

// Id de idempotencia (v4) para trigger_sos. No es un secreto: basta con que no colisione entre pulsaciones.
export function uuidv4(rnd: () => number = Math.random): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(rnd() * 16);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}
