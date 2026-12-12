// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/demo.check.mjs
import assert from 'node:assert/strict';

import { _reloj, activarDemo, clienteDemo, desactivarDemo, esDemo, onDemoChange, PIN_DEMO, QR_DEMO_PATH } from '../demo.ts';
import { parsePoint, rideErrorCode } from '../rideCore.ts';
import { parseRequest, parseStartResult } from '../driverCore.ts';

let t = Date.parse('2026-06-01T12:00:00Z');
_reloj.ahora = () => t;
const avanza = (s) => (t += s * 1000);
const rpc = async (n, a) => clienteDemo.rpc(n, a);
const okRpc = async (n, a) => {
  const r = await rpc(n, a);
  assert.equal(r.error, null, `${n}: ${r.error?.message}`);
  return r.data;
};
const falla = async (n, a, code) => assert.equal(rideErrorCode((await rpc(n, a)).error), code, n);
const filas = async (q) => (await q).data;

let avisos = 0;
const off = onDemoChange(() => avisos++);
assert.equal(esDemo(), false);
activarDemo();
assert.equal(esDemo(), true);
assert.equal((await clienteDemo.auth.getSession()).data.session.user.is_anonymous, false);
assert.equal(await okRpc('get_my_phone'), '59100000001');
assert.equal((await clienteDemo.rpc('get_my_phone').abortSignal(new AbortController().signal)).data, '59100000001'); // useMyPhone encadena abortSignal
assert.equal((await okRpc('get_my_driver_application'))[0].status, 'approved');

// --- Pasajero ---
const quote = (await okRpc('quote_fare', { p_kind: 'taxi', p_distance_m: 5000, p_duration_s: 600 }))[0];
assert.ok(quote.fare_cents >= quote.min_fare_cents && quote.min_fare_cents > 0 && quote.zone === 'urban');
const nuevo = { p_origin_lng: -63.1821, p_origin_lat: -17.7833, p_dest_lng: -63.195, p_dest_lat: -17.7667, p_origin_text: 'A', p_dest_text: 'B', p_offered_fare_cents: quote.fare_cents, p_passenger_count: 1, p_service_kind: 'taxi' };
const rideId = await okRpc('create_ride', nuevo);
await falla('create_ride', nuevo, 'passenger_has_open_ride');
const mio = async () => (await filas(clienteDemo.from('rides').select('*').eq('passenger_id', 'x'))).length;
assert.equal(await mio(), 0);
const ultimo = async () => (await filas(clienteDemo.from('rides').select('*').eq('passenger_id', (await clienteDemo.auth.getSession()).data.session.user.id).order('created_at', { ascending: false }).limit(1).maybeSingle()));
let r = await ultimo();
assert.equal(r.status, 'requested');
assert.deepEqual(parsePoint(r.origin), { lng: -63.1821, lat: -17.7833 });

assert.equal((await okRpc('get_ride_offers', { p_ride_id: rideId })).length, 0);
avanza(6);
assert.equal((await okRpc('get_ride_offers', { p_ride_id: rideId })).length, 1);
avanza(10);
const ofertas = await okRpc('get_ride_offers', { p_ride_id: rideId });
assert.equal(ofertas.length, 3);
for (const o of ofertas) {
  for (const k of ['offer_id', 'price_cents', 'expires_at', 'driver_full_name', 'rating_avg', 'rating_count', 'union_member_number', 'vehicle_kind', 'ownership', 'vehicle_brand', 'vehicle_model', 'vehicle_color', 'vehicle_plate', 'soat_valid', 'inspection_valid', 'ruat_registered']) assert.ok(o[k] !== undefined, k);
  assert.ok(Date.parse(o.expires_at) > t);
}
await falla('accept_offer', { p_offer_id: `${rideId}:9` }, 'offer_not_found');
await okRpc('accept_offer', { p_offer_id: ofertas[1].offer_id });
r = await ultimo();
assert.equal(r.status, 'assigned');
assert.equal((await filas(clienteDemo.from('profiles').select('full_name').eq('id', r.driver_id).maybeSingle())).full_name, 'Conductor Demo Dos');
assert.ok((await filas(clienteDemo.from('vehicles').select('*').eq('id', r.vehicle_id).maybeSingle())).plate.startsWith('DEMO-'));
assert.equal(await okRpc('get_my_ride_pin', { p_ride_id: rideId }), PIN_DEMO);
// Mensajes rápidos (pasajero): códigos por rol, idempotencia, límite de 5 s y respuesta simulada del conductor
const msg = (ride, code, id) => ({ p_ride_id: ride, p_code: code, p_client_id: id });
const MSG1 = '00000000-0000-4000-8000-00000000aa01';
const mensajes = (ride) => filas(clienteDemo.from('ride_messages').select('id,sender_id,code,created_at').eq('ride_id', ride).order('created_at').abortSignal(new AbortController().signal));
await falla('send_ride_message', msg(rideId, 'arriving', MSG1), 'invalid_code');
await falla('send_ride_message', msg(rideId, 'hola', MSG1), 'invalid_input');
await okRpc('send_ride_message', msg(rideId, 'at_door', MSG1));
await okRpc('send_ride_message', msg(rideId, 'at_door', MSG1)); // reintento con el mismo id
await falla('send_ride_message', msg(rideId, 'coming_2min', MSG1), 'invalid_input');
await falla('send_ride_message', msg(rideId, 'coming_2min', '00000000-0000-4000-8000-00000000aa02'), 'message_rate_limited');
assert.equal((await mensajes(rideId)).length, 1);
avanza(4);
let ms = await mensajes(rideId);
assert.deepEqual(ms.map((m) => m.code), ['at_door', 'arriving']);
assert.notEqual(ms[1].sender_id, ms[0].sender_id);
assert.equal((await mensajes('otro')).length, 0);
avanza(16); // 20 s desde la asignación
assert.equal((await ultimo()).status, 'driver_arrived');
assert.equal(await okRpc('get_ride_qr', { p_ride_id: rideId }), null, 'antes de iniciar el viaje el pasajero no ve el QR');
avanza(10);
assert.equal((await ultimo()).status, 'in_progress');
assert.equal(await okRpc('get_ride_qr', { p_ride_id: rideId }), QR_DEMO_PATH, 'en curso sí');
await falla('send_ride_message', msg(rideId, 'at_door', '00000000-0000-4000-8000-00000000aa03'), 'invalid_transition');
avanza(20);
r = await ultimo();
assert.equal(r.status, 'completed');
assert.ok(r.final_fare_cents > 0 && r.completed_at);
assert.equal(await okRpc('get_ride_qr', { p_ride_id: rideId }), QR_DEMO_PATH, 'terminado hace segundos: sigue');
await falla('confirm_payment', { p_ride_id: rideId, p_method: 'cash' }, 'not_allowed'); // el pasajero no declara el cobro
await okRpc('rate_ride', { p_ride_id: rideId, p_stars: 5 });
await falla('rate_ride', { p_ride_id: rideId, p_stars: 4 }, 'already_rated');
assert.equal((await filas(clienteDemo.from('ratings').select('stars').eq('ride_id', rideId).eq('rater_id', r.passenger_id).maybeSingle())).stars, 5);
// Historial y cancelación
const cancelable = await okRpc('create_ride', nuevo);
await okRpc('cancel_ride', { p_ride_id: cancelable, p_reason: 'x' });
assert.equal((await ultimo()).status, 'cancelled_passenger');
await falla('cancel_ride', { p_ride_id: cancelable, p_reason: 'x' }, 'invalid_transition');

// --- Conductor ---
const uid = r.passenger_id;
await okRpc('upsert_driver_location', { p_lng: -63.19, p_lat: -17.78, p_is_online: true });
const pedidos = (await okRpc('get_nearby_requests')).map(parseRequest);
assert.equal(pedidos.length, 3);
assert.ok(pedidos.every((p) => p.rideId && p.fareCents > 0 && Math.abs(p.origin.lat + 17.78) < 0.05));
await okRpc('make_offer', { p_ride_id: pedidos[0].rideId, p_price_cents: pedidos[0].fareCents });
assert.equal((await okRpc('get_nearby_requests')).length, 0);
const oferta = await filas(clienteDemo.from('ride_offers').select('*').eq('driver_id', uid).eq('status', 'active').limit(1).maybeSingle());
assert.equal(oferta.ride_id, pedidos[0].rideId);
const propio = () => filas(clienteDemo.from('rides').select('*').eq('driver_id', uid).in('status', ['assigned', 'driver_arrived', 'in_progress']).order('assigned_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle());
assert.equal(await propio(), null);
avanza(6);
assert.equal((await propio()).status, 'assigned');
assert.equal(await filas(clienteDemo.from('ride_offers').select('*').eq('driver_id', uid).eq('status', 'active').limit(1).maybeSingle()), null);
const viaje = pedidos[0].rideId;
await falla('start_ride', { p_ride_id: viaje, p_pin: PIN_DEMO }, 'invalid_transition');
await okRpc('driver_arrived', { p_ride_id: viaje });
// Mensajes rápidos (conductor): la respuesta simulada es la del pasajero
await okRpc('send_ride_message', msg(viaje, 'outside', '00000000-0000-4000-8000-00000000bb01'));
await falla('send_ride_message', msg(viaje, 'at_door', '00000000-0000-4000-8000-00000000bb02'), 'invalid_code');
avanza(4);
ms = await mensajes(viaje);
assert.deepEqual(ms.map((m) => m.code), ['outside', 'coming_2min']);
assert.deepEqual(parseStartResult(await okRpc('start_ride', { p_ride_id: viaje, p_pin: '0000' })), { ok: false, error: 'invalid_pin', attemptsLeft: 4 });
assert.deepEqual(parseStartResult(await okRpc('start_ride', { p_ride_id: viaje, p_pin: PIN_DEMO })), { ok: true });
assert.equal((await propio()).status, 'in_progress');
await okRpc('complete_ride', { p_ride_id: viaje });
assert.equal(await propio(), null);
const ganancias = await filas(clienteDemo.from('rides').select('*').eq('driver_id', uid).eq('status', 'completed').gte('completed_at', new Date(t - 31 * 86_400_000).toISOString()).order('completed_at', { ascending: false }).limit(1000));
assert.equal(ganancias.length, 4);
assert.equal(ganancias[0].id, viaje);
// QR de cobro del conductor y cobro declarado (el QR de la demo no es una imagen ni una ruta real)
assert.ok(QR_DEMO_PATH.startsWith('demo:'));
assert.equal((await okRpc('get_my_qr'))[0].path, QR_DEMO_PATH);
await falla('set_my_qr', { p_path: 'u/real.png' }, 'invalid_input');
await okRpc('set_my_qr', { p_path: 'demo:otro' });
assert.equal((await okRpc('get_my_qr'))[0].path, 'demo:otro');
await okRpc('clear_my_qr');
assert.equal((await okRpc('get_my_qr')).length, 0);
await okRpc('set_my_qr', { p_path: QR_DEMO_PATH });
assert.equal(ganancias[0].payment_method, null, 'sin declarar = sin registrar');
await falla('confirm_payment', { p_ride_id: viaje, p_method: 'tarjeta' }, 'invalid_input');
await okRpc('confirm_payment', { p_ride_id: viaje, p_method: 'qr' });
await okRpc('confirm_payment', { p_ride_id: viaje, p_method: 'qr' }); // idempotente
await okRpc('confirm_payment', { p_ride_id: viaje, p_method: 'cash' }); // corregible
assert.equal((await filas(clienteDemo.from('rides').select('payment_method').eq('id', viaje).maybeSingle())).payment_method, 'cash');
await falla('confirm_payment', { p_ride_id: 'nada', p_method: 'cash' }, 'ride_not_found');
const historial = await filas(clienteDemo.from('rides').select('id,payment_method').eq('driver_id', uid).eq('status', 'completed'));
assert.deepEqual(historial.map((x) => x.payment_method ?? 'none').sort(), ['cash', 'cash', 'none', 'qr']);
assert.equal((await clienteDemo.storage.from('driver-qr').download('x')).error.message, 'Función no disponible en modo prueba'); // en demo nunca se descarga una imagen
// PIN bloqueado tras 5 intentos
await okRpc('upsert_driver_location', { p_lng: -63.19, p_lat: -17.78, p_is_online: true });
const p2 = (await okRpc('get_nearby_requests'))[0].ride_id;
await okRpc('make_offer', { p_ride_id: p2, p_price_cents: 1500 });
avanza(6);
await okRpc('driver_arrived', { p_ride_id: p2 });
for (let i = 0; i < 5; i++) await okRpc('start_ride', { p_ride_id: p2, p_pin: '1111' });
assert.deepEqual(parseStartResult(await okRpc('start_ride', { p_ride_id: p2, p_pin: PIN_DEMO })), { ok: false, error: 'pin_locked', attemptsLeft: 0 });
await okRpc('cancel_ride', { p_ride_id: p2, p_reason: 'x' });
assert.equal((await filas(clienteDemo.from('rides').select('status').eq('id', p2).maybeSingle())).status, 'cancelled_driver');

// Retirar oferta: activa se retira y libera al conductor; aceptada responde offer_accepted; ajena no existe
await okRpc('upsert_driver_location', { p_lng: -63.19, p_lat: -17.78, p_is_online: true });
const p3 = (await okRpc('get_nearby_requests'))[0].ride_id;
const ofertaId = await okRpc('make_offer', { p_ride_id: p3, p_price_cents: 1500 });
assert.equal((await clienteDemo.rpc('withdraw_offer', { p_offer_id: ofertaId }).abortSignal(new AbortController().signal)).error, null); // useMyOffer/abortSignal
assert.equal(await filas(clienteDemo.from('ride_offers').select('*').eq('driver_id', uid).eq('status', 'active').limit(1).maybeSingle()), null);
await okRpc('withdraw_offer', { p_offer_id: ofertaId }); // idempotente
avanza(6);
assert.equal(await propio(), null); // retirada: el pasajero ficticio no la acepta
await falla('withdraw_offer', { p_offer_id: 'no-existe' }, 'offer_not_found');
const p4 = (await okRpc('get_nearby_requests'))[0].ride_id;
const ofertaB = await okRpc('make_offer', { p_ride_id: p4, p_price_cents: 1500 });
avanza(6);
await falla('withdraw_offer', { p_offer_id: ofertaB }, 'offer_accepted');
assert.equal((await propio()).id, p4);
await okRpc('cancel_ride', { p_ride_id: p4, p_reason: 'x' });
// RPC de administrador
const sosLista = await okRpc('admin_list_sos', { p_only_open: false });
assert.equal(sosLista.length, 1);
assert.equal(sosLista[0].handled_at, null);
assert.equal((await okRpc('admin_get_sos_contact', { p_sos_id: sosLista[0].id }))[0].phone, '59100000003');
await falla('admin_resolve_sos', { p_sos_id: 'x' }, 'sos_not_found');
await okRpc('admin_resolve_sos', { p_sos_id: sosLista[0].id });
assert.ok((await okRpc('admin_list_sos', { p_only_open: false }))[0].handled_at);

// --- Geo, canal, RPC desconocida ---
const lugares = (await clienteDemo.functions.invoke('geo', { body: { op: 'search', q: 'viru' } })).data.places;
assert.deepEqual(lugares.map((l) => l.name), ['Aeropuerto Viru Viru']);
assert.ok(['id', 'name', 'address', 'lat', 'lng'].every((k) => k in lugares[0]));
const ruta = (await clienteDemo.functions.invoke('geo', { body: { op: 'route', from: { lat: -17.78, lng: -63.18 }, to: { lat: -17.76, lng: -63.2 } } })).data;
assert.ok(ruta.distance_m > 0 && ruta.duration_s > 0 && ruta.geometry.length === 2);
assert.ok((await clienteDemo.functions.invoke('geo', { body: { op: 'x' } })).error);
let estadoCanal = null;
clienteDemo.channel('t').on('broadcast', {}, () => {}).subscribe((s) => (estadoCanal = s));
await Promise.resolve();
assert.equal(estadoCanal, 'SUBSCRIBED');
const canalFalso = clienteDemo.channel('t');
assert.equal(await canalFalso.unsubscribe(), 'ok'); // el removeChannel real lo exige tras salir de la demo
assert.doesNotThrow(() => canalFalso.teardown());
assert.equal((await rpc('no_existe')).error.message, 'Función no disponible en modo prueba');

// Pasadas 24 h el pasajero ya no ve el QR y el conductor ya no corrige el cobro
avanza(25 * 3600);
assert.equal(await okRpc('get_ride_qr', { p_ride_id: rideId }), null);
await falla('confirm_payment', { p_ride_id: viaje, p_method: 'qr' }, 'invalid_transition');

// Cerrar sesión apaga la demo y borra el estado
await clienteDemo.auth.signOut();
assert.equal(esDemo(), false);
assert.equal((await clienteDemo.auth.getSession()).data.session, null);
assert.ok(avisos >= 2);
off();
desactivarDemo();
console.log('demo.check: ok');
