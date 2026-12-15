// Modo demo: cliente falso con datos ficticios en memoria (misma idea que apps/admin/src/lib/demo.ts). Nada de aquí llega a Supabase.
// Sin imports de React Native/Expo (solo tipos): lo corre también el check de Node (__checks__/demo.check.mjs).
// El estado avanza de forma perezosa según las marcas de tiempo (sin timers): la app ya relee cada 5 s.
import type { Session } from '@supabase/supabase-js';

import { distanceM } from './rideCore.ts';

type Pt = { lat: number; lng: number };
type Fila = Record<string, unknown>;
type Args = Record<string, unknown>;
type Err = { message: string } | null;

// Reloj inyectable: el check lo reemplaza para no esperar segundos reales.
export const _reloj = { ahora: () => Date.now() };
const ahora = () => _reloj.ahora();
const iso = (t: number) => new Date(t).toISOString();

// --- Bandera (en memoria, sin persistir: matar la app vuelve al login) ---
let demo = false;
let estado: Estado | undefined;
const oyentes = new Set<() => void>();
export const esDemo = () => demo;
export const DEMO_BANNER_H = 24; // alto del aviso superpuesto: las pantallas bajan esto para no quedar tapadas
const avisar = () => oyentes.forEach((f) => f());
export const activarDemo = () => {
  demo = true;
  avisar();
};
export const desactivarDemo = () => {
  demo = false;
  estado = undefined;
  avisar();
};
export const onDemoChange = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};

// --- Datos ficticios (claramente falsos), alrededor de la Plaza 24 de Septiembre ---
export const PIN_DEMO = '4821';
const UID = '00000000-0000-4000-8000-0000000000d0';
const PAX = '00000000-0000-4000-8000-0000000000d9';
const PHONE = '59100000001';
// Cobro con QR: la ruta 'demo:' no es una imagen (QrView dibuja un tablero que ninguna cámara lee, con la palabra DEMO) ni abre nada al escanearlo.
export const QR_DEMO_PATH = 'demo:qr-conductor';
const DEMO_SOS_ID = '00000000-0000-4000-8000-0000000000f1';
const VEH_PROPIO = 'demo-veh-propio';
const PLAZA: Pt = { lat: -17.7833, lng: -63.1821 };
const SESION = { access_token: 'demo', user: { id: UID, is_anonymous: false, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } } as unknown as Session;

// Coordenadas aproximadas: solo para que la búsqueda de destino tenga algo que mostrar.
const LUGARES = [
  { id: 'demo-lugar-1', name: 'Plaza 24 de Septiembre', address: 'Centro, Santa Cruz de la Sierra', ...PLAZA },
  { id: 'demo-lugar-2', name: 'Aeropuerto Viru Viru', address: 'Viru Viru, Santa Cruz de la Sierra', lat: -17.6448, lng: -63.1354 },
  { id: 'demo-lugar-3', name: 'Terminal Bimodal', address: 'Av. Brasil, Santa Cruz de la Sierra', lat: -17.7794, lng: -63.1639 },
  { id: 'demo-lugar-4', name: 'Mercado Los Pozos', address: 'Av. Cristo Redentor, Santa Cruz de la Sierra', lat: -17.7787, lng: -63.1733 },
  { id: 'demo-lugar-5', name: 'Parque Urbano', address: 'Av. Roque Aguilera, Santa Cruz de la Sierra', lat: -17.7766, lng: -63.1979 },
  { id: 'demo-lugar-6', name: 'Equipetrol', address: 'Barrio Equipetrol, Santa Cruz de la Sierra', lat: -17.7667, lng: -63.195 },
  { id: 'demo-lugar-7', name: 'Ventura Mall', address: 'Av. Banzer, Santa Cruz de la Sierra', lat: -17.7567, lng: -63.1847 },
  { id: 'demo-lugar-8', name: 'Cristo Redentor', address: 'Av. Cristo Redentor, Santa Cruz de la Sierra', lat: -17.76, lng: -63.18 },
];

// Conductores ficticios que ofertan al pasajero. Cada uno tiene un vehículo por tipo (la oferta sigue el tipo del viaje).
const CONDUCTORES = [
  { id: '00000000-0000-4000-8000-0000000000e1', name: 'Conductor Demo Uno', member: 'DEMO-11', rating: 4.9, count: 128, brand: 'Toyota', model: 'Corolla', color: 'Blanco' },
  { id: '00000000-0000-4000-8000-0000000000e2', name: 'Conductor Demo Dos', member: 'DEMO-12', rating: 4.7, count: 64, brand: 'Suzuki', model: 'Swift', color: 'Gris' },
  { id: '00000000-0000-4000-8000-0000000000e3', name: 'Conductor Ficticio Tres', member: 'DEMO-13', rating: 4.5, count: 17, brand: 'Nissan', model: 'Sentra', color: 'Negro' },
];
const kindDe = (k: unknown): 'taxi' | 'moto' => (k === 'moto' ? 'moto' : 'taxi');
const vehDe = (i: number, k: 'taxi' | 'moto') => `demo-veh-${i}-${k}`;
const OFERTAS_S = [5, 10, 15]; // segundos tras crear el viaje en que llega cada oferta
const FACTOR = [1, 1.1, 1.2];
const OFERTA_VIDA_MS = 120_000;
const RESPUESTA_MS = 4000; // el otro contesta a un mensaje rápido a los 4 s
// Mensajes rápidos: rol dueño de cada código y la respuesta simulada del otro.
const CODIGOS: Record<string, 'pasajero' | 'conductor'> = { at_door: 'pasajero', coming_2min: 'pasajero', cant_find_you: 'pasajero', arriving: 'conductor', outside: 'conductor', traffic: 'conductor' };
const RESPUESTA = { pasajero: 'arriving', conductor: 'coming_2min' } as const; // clave = rol del usuario
const ACEPTA_MS = 5000; // el pasajero ficticio acepta la oferta del conductor a los 5 s
// Segundos desde la asignación: conductor llega, inicia, termina (solo viajes donde el usuario es pasajero).
const PASOS_S = [15, 25, 45];
const FLUJO = ['assigned', 'driver_arrived', 'in_progress', 'completed'];
const ABIERTO = ['requested', 'assigned', 'driver_arrived', 'in_progress'];
const redondea = (c: number) => Math.ceil(c / 100) * 100; // a bolivianos enteros, como la tarifa real
const tarifa = (kind: 'taxi' | 'moto', m: number) => redondea(kind === 'moto' ? 300 + 0.2 * m : 500 + 0.3 * m);

type Viaje = {
  id: string; rol: 'pasajero' | 'conductor'; status: string; kind: 'taxi' | 'moto';
  passenger_id: string; driver_id: string | null; vehicle_id: string | null;
  offered: number; final: number | null; origin: Pt; dest: Pt; origin_text: string; dest_text: string;
  passengers: number; comment: string | null; created: number; expires: number;
  assigned: number | null; completed: number | null; cancelled: number | null; subidas: number; fallos: number; pago: 'cash' | 'qr' | null;
};
type Pedido = { id: string; origin: Pt; dest: Pt; origin_text: string; dest_text: string; fare: number; passengers: number; comment: string | null };
type Oferta = { id: string; price: number; created: number; expires: number; status: 'active' | 'accepted' | 'withdrawn'; pedido: Pedido };
type Mensaje = { id: string; ride_id: string; code: string; at: number }; // solo los del usuario; la respuesta del otro se deriva
type Estado = {
  viajes: Viaje[]; ofertas: Oferta[]; stars: Record<string, number>; contacto: { name: string; phone: string } | null;
  pos: Pt; online: boolean; lote: number; n: number; pedidos: Map<string, Pedido>; sosAtendido: boolean; mensajes: Mensaje[]; qr: { path: string; at: number } | null;
};

function nuevoEstado(): Estado {
  const t = ahora();
  const h = (hora: number) => t - hora * 3_600_000;
  const base = (id: string, rol: Viaje['rol'], desde: number, hasta: number, hace: number, status: string, final: number | null, d: number | null): Viaje => ({
    id, rol, status, kind: 'taxi', passenger_id: rol === 'pasajero' ? UID : PAX, driver_id: rol === 'conductor' ? UID : d === null ? null : CONDUCTORES[d].id,
    vehicle_id: rol === 'conductor' ? VEH_PROPIO : d === null ? null : vehDe(d, 'taxi'), offered: final ?? 2000, final,
    origin: LUGARES[desde], dest: LUGARES[hasta], origin_text: LUGARES[desde].name, dest_text: LUGARES[hasta].name, passengers: 1, comment: null,
    created: h(hace) - 20 * 60_000, expires: h(hace), assigned: d === null && rol === 'pasajero' ? null : h(hace) - 15 * 60_000,
    completed: status === 'completed' ? h(hace) : null, cancelled: status.startsWith('cancelled') ? h(hace) : null, subidas: 0, fallos: 0, pago: null,
  });
  return {
    viajes: [
      base('demo-viaje-p1', 'pasajero', 0, 5, 26, 'completed', 2000, 0),
      base('demo-viaje-p2', 'pasajero', 2, 6, 75, 'completed', 2650, 1),
      base('demo-viaje-p3', 'pasajero', 3, 1, 120, 'cancelled_passenger', null, null),
      base('demo-viaje-c1', 'conductor', 0, 2, 3, 'completed', 1800, null),
      base('demo-viaje-c2', 'conductor', 4, 7, 28, 'completed', 2500, null),
      base('demo-viaje-c3', 'conductor', 5, 0, 100, 'completed', 3200, null),
    ].map((v) => (v.id === 'demo-viaje-c1' ? { ...v, pago: 'cash' as const } : v.id === 'demo-viaje-c2' ? { ...v, pago: 'qr' as const } : v)), // c3 queda sin registrar
    ofertas: [], stars: {}, contacto: { name: 'Contacto Demo', phone: '59100000003' },
    pos: PLAZA, online: false, lote: 0, n: 0, pedidos: new Map(), sosAtendido: false, mensajes: [], qr: { path: QR_DEMO_PATH, at: t - 2 * 86_400_000 },
  };
}
const est = () => (estado ??= nuevoEstado());

const vigente = (e: Estado) => e.viajes.find((v) => v.rol === 'conductor' && ABIERTO.includes(v.status));

// Trae el estado a "ahora": vencimientos, asignación por el pasajero ficticio y avance del viaje del pasajero.
function avanzar(e: Estado) {
  const t = ahora();
  for (const o of e.ofertas) {
    if (o.status !== 'active' || t < o.created + ACEPTA_MS) continue;
    o.status = 'accepted';
    const p = o.pedido;
    e.viajes.push({
      id: p.id, rol: 'conductor', status: 'assigned', kind: 'taxi', passenger_id: PAX, driver_id: UID, vehicle_id: VEH_PROPIO,
      offered: p.fare, final: o.price, origin: p.origin, dest: p.dest, origin_text: p.origin_text, dest_text: p.dest_text, passengers: p.passengers, comment: p.comment,
      created: o.created - 20_000, expires: o.created + 600_000, assigned: o.created + ACEPTA_MS, completed: null, cancelled: null, subidas: 0, fallos: 0, pago: null,
    });
  }
  for (const v of e.viajes) {
    if (v.status === 'requested' && t > v.expires) v.status = 'expired';
    if (v.rol !== 'pasajero' || !v.assigned || !ABIERTO.includes(v.status) || v.status === 'requested') continue;
    const dt = (t - v.assigned) / 1000;
    const paso = PASOS_S.filter((s) => dt >= s).length; // 0..3
    if (paso > FLUJO.indexOf(v.status)) {
      v.status = FLUJO[paso];
      if (paso === 3) v.completed = v.assigned + PASOS_S[2] * 1000;
    }
  }
}

const ok = (data: unknown) => ({ data, error: null as Err });
const fallo = (message: string) => ({ data: null, error: { message } as Err });
const falla = (m: string): never => {
  throw new Error(m);
};
const viajeDe = (e: Estado, id: unknown) => e.viajes.find((v) => v.id === id) ?? falla('ride_not_found');
const pt = (p: Pt) => ({ type: 'Point', coordinates: [p.lng, p.lat] });

// Ofertas visibles de un viaje del pasajero ('requested'): llegan escalonadas y vencen a los 2 min.
function ofertasDe(v: Viaje, t: number) {
  if (v.status !== 'requested') return [];
  return OFERTAS_S.map((s, i) => ({ i, at: v.created + s * 1000 })).filter((o) => t >= o.at && t < o.at + OFERTA_VIDA_MS);
}

function pedidosCercanos(e: Estado): Fila[] {
  if (!e.online || e.ofertas.some((o) => o.status === 'active') || vigente(e)) return [];
  const desv = [[0.004, 0.002], [-0.006, 0.005], [0.009, -0.004]];
  return desv.map(([dy, dx], i) => {
    const origin = { lat: e.pos.lat + dy, lng: e.pos.lng + dx };
    const dest = { lat: origin.lat - dy * 4, lng: origin.lng + dx * 5 + 0.01 };
    const p: Pedido = {
      id: `demo-pedido-${e.lote}-${i}`, origin, dest, origin_text: `Recogida demo ${i + 1}`, dest_text: `Destino demo ${i + 1}`,
      fare: tarifa('taxi', distanceM(origin, dest) * 1.3), passengers: i + 1, comment: i === 1 ? 'Llevo una maleta (demo)' : null,
    };
    e.pedidos.set(p.id, p);
    return {
      ride_id: p.id, origin_text: p.origin_text, destination_text: p.dest_text, origin_lat: origin.lat, origin_lng: origin.lng,
      dest_lat: dest.lat, dest_lng: dest.lng, offered_fare_cents: p.fare, passenger_count: p.passengers, comment: p.comment,
      distance_m: Math.round(distanceM(e.pos, origin)), expires_in_s: 60, service_kind: 'taxi', fare_zone: 'urban', pickup_surcharge_cents: 0,
    };
  });
}

const DOCS = ['license', 'ci_front', 'ci_back', 'ruat', 'soat', 'vehicle_photo', 'selfie', 'inspection'];

function rpc(nombre: string, a: Args = {}) {
  const e = est();
  avanzar(e);
  const t = ahora();
  try {
    switch (nombre) {
      case 'get_my_phone':
        return ok(PHONE);
      case 'set_my_phone':
      case 'submit_driver_application':
      case 'register_push_token':
      case 'unregister_push_token':
        return ok(null);
      case 'get_my_driver_application': {
        const vence = iso(t + 300 * 86_400_000).slice(0, 10);
        return ok([{
          status: 'approved', rejected_reason: null, union_member_number: 'DEMO-01', ci_number: '1234567',
          vehicle: { kind: 'taxi', plate: 'DEMO-001', brand: 'Toyota', model: 'Vitz', color: 'Amarillo', year: 2018, ruat: 'DEMO0001', ownership: 'owner', owner_name: null, proposed_soat_expires_at: vence, proposed_inspection_expires_at: vence },
          documents: DOCS.map((type) => ({ type, storage_path: `${UID}/${type}-demo.jpg`, status: 'approved', reason: null })),
        }]);
      }
      case 'quote_fare': {
        const kind = kindDe(a.p_kind);
        const fare = tarifa(kind, Number(a.p_distance_m) || 0);
        return ok([{ fare_cents: fare, min_fare_cents: Math.max(kind === 'moto' ? 300 : 500, redondea(fare * 0.8)), zone: 'urban' }]);
      }
      case 'create_ride': {
        if (e.viajes.some((v) => v.rol === 'pasajero' && ABIERTO.includes(v.status))) falla('passenger_has_open_ride');
        const id = `demo-viaje-n${++e.n}`;
        e.viajes.push({
          id, rol: 'pasajero', status: 'requested', kind: kindDe(a.p_service_kind), passenger_id: UID, driver_id: null, vehicle_id: null,
          offered: Number(a.p_offered_fare_cents), final: null, origin: { lat: Number(a.p_origin_lat), lng: Number(a.p_origin_lng) }, dest: { lat: Number(a.p_dest_lat), lng: Number(a.p_dest_lng) },
          origin_text: String(a.p_origin_text ?? ''), dest_text: String(a.p_dest_text ?? ''), passengers: Number(a.p_passenger_count) || 1, comment: a.p_comment ? String(a.p_comment) : null,
          created: t, expires: t + 600_000, assigned: null, completed: null, cancelled: null, subidas: 0, fallos: 0, pago: null,
        });
        return ok(id);
      }
      case 'get_ride_offers': {
        const v = viajeDe(e, a.p_ride_id);
        return ok(ofertasDe(v, t).map(({ i, at }) => ({
          offer_id: `${v.id}:${i}`, price_cents: redondea(v.offered * FACTOR[i]), expires_at: iso(at + OFERTA_VIDA_MS), expires_in_s: Math.max(0, Math.floor((at + OFERTA_VIDA_MS - t) / 1000)),
          driver_full_name: CONDUCTORES[i].name, rating_avg: CONDUCTORES[i].rating, rating_count: CONDUCTORES[i].count, union_member_number: CONDUCTORES[i].member,
          vehicle_kind: v.kind, ownership: i === 2 ? 'hired' : 'owner', vehicle_brand: CONDUCTORES[i].brand, vehicle_model: CONDUCTORES[i].model, vehicle_color: CONDUCTORES[i].color,
          vehicle_plate: `DEMO-${v.kind === 'moto' ? 2 : 1}0${i + 1}`, soat_valid: true, inspection_valid: true, ruat_registered: true,
        })));
      }
      case 'accept_offer': {
        const [rideId, idx] = String(a.p_offer_id).split(':');
        const v = e.viajes.find((x) => x.id === rideId) ?? falla('offer_not_found');
        const i = Number(idx);
        if (!OFERTAS_S[i] || t < v.created + OFERTAS_S[i] * 1000) falla('offer_not_found');
        if (v.status !== 'requested') falla('ride_not_open');
        if (t >= v.created + OFERTAS_S[i] * 1000 + OFERTA_VIDA_MS) falla('offer_expired');
        Object.assign(v, { status: 'assigned', driver_id: CONDUCTORES[i].id, vehicle_id: vehDe(i, v.kind), final: redondea(v.offered * FACTOR[i]), assigned: t });
        return ok(v.id);
      }
      case 'raise_ride_fare': {
        const v = viajeDe(e, a.p_ride_id);
        if (v.status !== 'requested') falla('invalid_transition');
        if (v.subidas >= 3) falla('fare_raise_limit');
        const f = Number(a.p_fare_cents);
        if (!(f > v.offered && f <= v.offered * 2)) falla('invalid_fare');
        v.offered = f;
        v.subidas++;
        return ok(null);
      }
      case 'cancel_ride': {
        const v = viajeDe(e, a.p_ride_id);
        if (!ABIERTO.includes(v.status)) falla('invalid_transition');
        v.status = v.rol === 'pasajero' ? 'cancelled_passenger' : 'cancelled_driver';
        v.cancelled = t;
        return ok(null);
      }
      case 'get_my_ride_pin':
        viajeDe(e, a.p_ride_id);
        return ok(PIN_DEMO);
      case 'get_ride_contact': {
        const v = viajeDe(e, a.p_ride_id);
        return ok([{ phone: '59100000002', full_name: v.rol === 'pasajero' ? 'Conductor Demo' : 'Pasajero Demo' }]);
      }
      case 'create_trip_share':
        viajeDe(e, a.p_ride_id);
        return ok('demo'); // shareTrip no arma ningún link en demo; esto solo evita un error si algo lo llama
      case 'revoke_trip_shares':
        viajeDe(e, a.p_ride_id);
        return ok(null);
      case 'send_ride_message': {
        const v = viajeDe(e, a.p_ride_id);
        const code = String(a.p_code);
        const id = String(a.p_client_id);
        if (!Object.hasOwn(CODIGOS, code)) falla('invalid_input');
        if (CODIGOS[code] !== v.rol) falla('invalid_code');
        const previo = e.mensajes.find((m) => m.id === id);
        if (previo) return previo.ride_id === v.id && previo.code === code ? ok(null) : fallo('invalid_input'); // reintento idempotente
        if (v.status !== 'assigned' && v.status !== 'driver_arrived') falla('invalid_transition');
        const propios = e.mensajes.filter((m) => m.ride_id === v.id);
        if (propios.some((m) => t - m.at < 5000)) falla('message_rate_limited');
        if (propios.length >= 20) falla('too_many_messages');
        e.mensajes.push({ id, ride_id: v.id, code, at: t });
        return ok(null);
      }
      case 'trigger_sos':
        return ok(`demo-sos-${String(a.p_client_event_id)}`);
      case 'rate_ride': {
        const v = viajeDe(e, a.p_ride_id);
        const s = Number(a.p_stars);
        if (v.status !== 'completed') falla('ride_not_completed');
        if (!(s >= 1 && s <= 5)) falla('invalid_input');
        if (e.stars[v.id]) falla('already_rated');
        e.stars[v.id] = s;
        return ok(null);
      }
      case 'get_my_trusted_contact':
        return ok(e.contacto ? [e.contacto] : []);
      case 'set_my_trusted_contact': {
        const p = String(a.p_phone);
        e.contacto = { name: String(a.p_name), phone: p.startsWith('591') ? p : `591${p}` };
        return ok(null);
      }
      case 'clear_my_trusted_contact':
        e.contacto = null;
        return ok(null);
      // --- Conductor ---
      case 'upsert_driver_location':
        e.pos = { lat: Number(a.p_lat), lng: Number(a.p_lng) };
        e.online = a.p_is_online === true;
        return ok(null);
      case 'get_nearby_requests':
        return ok(pedidosCercanos(e));
      case 'make_offer': {
        const p = e.pedidos.get(String(a.p_ride_id)) ?? falla('ride_not_found');
        const price = Number(a.p_price_cents);
        if (!e.online) falla('driver_offline');
        if (!(price > 0)) falla('invalid_fare');
        if (e.ofertas.some((o) => o.status === 'active') || vigente(e)) falla('driver_busy');
        const id = `demo-oferta-${++e.n}`;
        e.ofertas.push({ id, price, created: t, expires: t + 60_000, status: 'active', pedido: p });
        e.lote++;
        e.pedidos.clear();
        return ok(id);
      }
      case 'withdraw_offer': {
        const o = e.ofertas.find((x) => x.id === a.p_offer_id) ?? falla('offer_not_found');
        if (o.status === 'accepted') falla('offer_accepted'); // el pasajero ficticio ya la aceptó
        o.status = 'withdrawn';
        return ok(null);
      }
      // --- Administrador (la sesión demo no es admin: solo para que la RPC exista si algún día se muestra) ---
      case 'admin_list_sos':
        return ok([{ id: DEMO_SOS_ID, created_at: iso(t - 300_000), handled_at: e.sosAtendido ? iso(t) : null, ride_id: null, reporter_name: 'Usuario Demo', passenger_name: null, driver_name: null, service_kind: null, origin_text: null, destination_text: null, lat: PLAZA.lat, lng: PLAZA.lng }]);
      case 'admin_get_sos_contact':
        return ok(e.contacto ? [e.contacto] : []);
      case 'admin_resolve_sos':
        if (a.p_sos_id !== DEMO_SOS_ID) falla('sos_not_found');
        e.sosAtendido = true;
        return ok(null);
      case 'driver_arrived': {
        const v = viajeDe(e, a.p_ride_id);
        if (v.rol !== 'conductor' || v.status !== 'assigned') falla('invalid_transition');
        v.status = 'driver_arrived';
        return ok(null);
      }
      case 'start_ride': {
        const v = viajeDe(e, a.p_ride_id);
        if (v.rol !== 'conductor' || v.status !== 'driver_arrived') falla('invalid_transition');
        if (v.fallos >= 5) return ok({ ok: false, error: 'pin_locked' });
        if (a.p_pin === PIN_DEMO) {
          v.status = 'in_progress';
          return ok({ ok: true });
        }
        v.fallos++;
        return ok(v.fallos >= 5 ? { ok: false, error: 'pin_locked' } : { ok: false, error: 'invalid_pin', attempts_left: 5 - v.fallos });
      }
      case 'get_my_qr':
        return ok(e.qr ? [{ path: e.qr.path, updated_at: iso(e.qr.at) }] : []);
      case 'set_my_qr': {
        const p = String(a.p_path ?? '');
        if (!p.startsWith('demo:')) falla('invalid_input');
        e.qr = { path: p, at: t };
        return ok(iso(t));
      }
      case 'clear_my_qr':
        e.qr = null;
        return ok(null);
      case 'get_ride_qr': {
        // Como el servidor: solo el pasajero del viaje, en curso o hasta 24 h después de terminar, y solo si el conductor tiene QR.
        const v = viajeDe(e, a.p_ride_id);
        const vivo = v.status === 'in_progress' || (v.status === 'completed' && v.completed !== null && t - v.completed < 86_400_000);
        return ok(v.rol === 'pasajero' && vivo ? QR_DEMO_PATH : null);
      }
      case 'confirm_payment': {
        const v = viajeDe(e, a.p_ride_id);
        if (a.p_method !== 'cash' && a.p_method !== 'qr') falla('invalid_input');
        if (v.rol !== 'conductor') falla('not_allowed');
        if (v.status !== 'completed' || v.completed === null || t - v.completed >= 86_400_000) falla('invalid_transition');
        v.pago = a.p_method as 'cash' | 'qr';
        return ok(null);
      }
      case 'complete_ride': {
        const v = viajeDe(e, a.p_ride_id);
        if (v.rol !== 'conductor' || v.status !== 'in_progress') falla('invalid_transition');
        Object.assign(v, { status: 'completed', completed: t, final: v.final ?? v.offered });
        return ok(null);
      }
      default:
        return fallo('Función no disponible en modo prueba');
    }
  } catch (x) {
    return fallo((x as Error).message);
  }
}

// Tablas legibles por RLS que lee la app. Geografía como GeoJSON (parsePoint lo acepta).
function tabla(nombre: string): Fila[] {
  const e = est();
  avanzar(e);
  switch (nombre) {
    case 'rides':
      return e.viajes.map((v) => ({
        id: v.id, status: v.status, service_kind: v.kind, offered_fare_cents: v.offered, final_fare_cents: v.final, origin_text: v.origin_text, destination_text: v.dest_text,
        origin: pt(v.origin), destination: pt(v.dest), passenger_count: v.passengers, comment: v.comment, passenger_id: v.passenger_id, driver_id: v.driver_id, vehicle_id: v.vehicle_id,
        created_at: iso(v.created), expires_at: iso(v.expires), assigned_at: v.assigned ? iso(v.assigned) : null, completed_at: v.completed ? iso(v.completed) : null, cancelled_at: v.cancelled ? iso(v.cancelled) : null, cancel_reason: null, payment_method: v.pago,
      }));
    case 'ride_offers':
      return e.ofertas.map((o) => ({ id: o.id, ride_id: o.pedido.id, price_cents: o.price, created_at: iso(o.created), expires_at: iso(o.expires), driver_id: UID, status: o.status }));
    case 'ride_messages':
      return e.mensajes.flatMap((m) => {
        const v = e.viajes.find((x) => x.id === m.ride_id)!;
        const otro = v.rol === 'pasajero' ? (v.driver_id ?? PAX) : PAX;
        const mio = { id: m.id, ride_id: m.ride_id, sender_id: UID, code: m.code, created_at: iso(m.at) };
        const resp = { id: `${m.id}:r`, ride_id: m.ride_id, sender_id: otro, code: RESPUESTA[v.rol], created_at: iso(m.at + RESPUESTA_MS) };
        return ahora() >= m.at + RESPUESTA_MS ? [mio, resp] : [mio];
      });
    case 'ratings':
      return Object.entries(e.stars).map(([ride_id, stars]) => ({ ride_id, rater_id: UID, stars }));
    case 'profiles':
      return [
        { id: UID, full_name: 'Usuario Demo', rating_avg: 4.9 },
        { id: PAX, full_name: 'Pasajero Ficticio', rating_avg: 4.8 },
        ...CONDUCTORES.map((c) => ({ id: c.id, full_name: c.name, rating_avg: c.rating })),
      ];
    case 'drivers':
      return [{ profile_id: UID, union_member_number: 'DEMO-01' }, ...CONDUCTORES.map((c) => ({ profile_id: c.id, union_member_number: c.member }))];
    case 'vehicles':
      return [
        { id: VEH_PROPIO, brand: 'Toyota', model: 'Vitz', color: 'Amarillo', plate: 'DEMO-001', kind: 'taxi' },
        ...CONDUCTORES.flatMap((c, i) => (['taxi', 'moto'] as const).map((kind) => ({ id: vehDe(i, kind), brand: c.brand, model: c.model, color: c.color, plate: `DEMO-${kind === 'moto' ? 2 : 1}0${i + 1}`, kind }))),
      ];
    case 'app_config':
      return [{ long_stop_s: 300, min_android_version_code: 0 }];
    default:
      return [];
  }
}

// Consulta encadenable y thenable (como en el panel): solo los métodos que usa la app.
type Orden = { col: string; asc: boolean; nullsFirst: boolean };
class Consulta implements PromiseLike<{ data: unknown; error: Err }> {
  private filtros: ((x: Fila) => boolean)[] = [];
  private orden?: Orden;
  private max = Infinity;
  private uno = false;
  private nombre: string;
  constructor(nombre: string) {
    this.nombre = nombre; // sin parameter property: Node en modo strip-only no la soporta
  }
  select() { return this; }
  eq(c: string, v: unknown) { this.filtros.push((x) => x[c] === v); return this; }
  in(c: string, vs: unknown[]) { this.filtros.push((x) => vs.includes(x[c])); return this; }
  gte(c: string, v: unknown) { this.filtros.push((x) => x[c] != null && (x[c] as string) >= (v as string)); return this; }
  order(col: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    const asc = o.ascending ?? true;
    this.orden = { col, asc, nullsFirst: o.nullsFirst ?? !asc }; // como Postgres: nulos al final en ASC, al inicio en DESC
    return this;
  }
  limit(n: number) { this.max = n; return this; }
  maybeSingle() { this.uno = true; return this; }
  abortSignal() { return this; } // sin red que abortar
  then<R1, R2>(f?: ((v: { data: unknown; error: Err }) => R1 | PromiseLike<R1>) | null, r?: ((e: unknown) => R2 | PromiseLike<R2>) | null) {
    let filas = tabla(this.nombre).filter((x) => this.filtros.every((g) => g(x)));
    const o = this.orden;
    if (o) {
      filas = [...filas].sort((x, y) => {
        const a = x[o.col] as string | number | null;
        const b = y[o.col] as string | number | null;
        if (a == null || b == null) return a == null && b == null ? 0 : (a == null) === o.nullsFirst ? -1 : 1;
        return (a < b ? -1 : a > b ? 1 : 0) * (o.asc ? 1 : -1);
      });
    }
    filas = filas.slice(0, this.max);
    return Promise.resolve(ok(this.uno ? (filas[0] ?? null) : filas)).then(f, r);
  }
}

function geo(body: Args) {
  switch (body.op) {
    case 'search': {
      const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      const q = norm(String(body.q ?? ''));
      return ok({ places: LUGARES.filter((l) => norm(`${l.name} ${l.address}`).includes(q)) });
    }
    case 'reverse':
      return ok({ name: 'Ubicación demo', address: 'Santa Cruz de la Sierra' });
    case 'route': {
      const from = body.from as Pt;
      const to = body.to as Pt;
      const m = Math.round(distanceM(from, to));
      return ok({ geometry: [[from.lng, from.lat], [to.lng, to.lat]], distance_m: m, duration_s: Math.round(m / (25 / 3.6)) });
    }
    default:
      return fallo('Función no disponible en modo prueba');
  }
}

type Canal = { on: (...a: unknown[]) => Canal; subscribe: (cb?: (s: string) => void) => Canal; unsubscribe: () => Promise<string>; teardown: () => void };

// Solo lo que usa la app hoy. Una RPC no soportada devuelve error; un método ausente lanza TypeError: una API nueva de la app debe añadirse aquí.
export const clienteDemo = {
  // abortSignal: lo encadena el cliente real (useMyPhone, push); en demo no hay red que abortar y devuelve la misma promesa.
  rpc: (n: string, a?: Args) => {
    const p = Object.assign(Promise.resolve(rpc(n, a)), { abortSignal: () => p });
    return p;
  },
  from: (t: string) => new Consulta(t),
  functions: {
    invoke: async (n: string, o?: { body?: Args }) => (n === 'geo' ? geo(o?.body ?? {}) : n === 'delete-account' ? ok({}) : fallo('Función no disponible en modo prueba')),
  },
  storage: { from: () => ({ upload: async () => ok({ path: '' }), list: async () => ok([]), remove: async () => ok([]), download: async () => fallo('Función no disponible en modo prueba') }) },
  // Canal mudo: confirma la suscripción y nunca emite; el respaldo por sondeo (5 s) mantiene la app al día.
  channel: (): Canal => {
    // unsubscribe/teardown: tras salir de la demo, removeChannel del cliente real los llama sobre este canal falso.
    const c: Canal = { on: () => c, subscribe: (cb) => { if (cb) queueMicrotask(() => cb('SUBSCRIBED')); return c; }, unsubscribe: async () => 'ok', teardown: () => {} };
    return c;
  },
  getChannels: () => [] as { topic: string }[],
  removeChannel: async () => 'ok',
  realtime: { setAuth: async () => {} },
  auth: {
    getSession: async () => ok({ session: demo ? SESION : null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    exchangeCodeForSession: async () => fallo('Función no disponible en modo prueba'),
    signOut: async () => {
      desactivarDemo();
      return { error: null };
    },
    startAutoRefresh: async () => {},
    stopAutoRefresh: async () => {},
  },
};
