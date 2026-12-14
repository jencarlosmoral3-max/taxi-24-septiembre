// E2E del viaje completo contra un Supabase LOCAL real (Auth + PostgREST + Realtime + Storage).
// Usa los mismos RPC, parámetros, selects y topics que la app (apps/mobile/src/lib/*). Un hallazgo del producto es un FAIL, no se esconde.
// Uso: SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node supabase/tests/e2e/viaje.mjs
// La clave service_role solo crea al admin (el rol vive en app_metadata y ningún cliente puede asignárselo).
// Requiere el stack local con auth.email.enabled = true (en config.jsonc está en false: el CI lo activa solo en su copia).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID, randomInt } from 'node:crypto';

// supabase-js vive en apps/mobile (pnpm no lo hoistea a la raíz): sin dependencias nuevas.
const { createClient } = createRequire(new URL('../../../apps/mobile/package.json', import.meta.url))('@supabase/supabase-js');

const URL_ = process.env.SUPABASE_URL ?? '';
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const host = (() => { try { return new URL(URL_).hostname; } catch { return ''; } })();
if (host !== 'localhost' && host !== '127.0.0.1') {
  console.error(`E2E se niega a correr: SUPABASE_URL debe ser localhost o 127.0.0.1 (recibí "${URL_}").`);
  process.exit(2);
}
if (!ANON || !SERVICE) { console.error('Faltan SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY.'); process.exit(2); }

const WAIT_MS = Number(process.env.E2E_WAIT_MS ?? 15000); // tope de espera por evento Realtime
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const client = () => createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const run = randomUUID().slice(0, 8);
const digits = (n) => Array.from({ length: n }, () => randomInt(10)).join('');
const phone = () => `591${randomInt(6, 8)}${digits(7)}`;

// --- Runner: un paso que falla se anota y aborta su sección; las demás secciones siguen. ---
const results = [];
let current = '';
async function step(name, fn) {
  try {
    const v = await fn();
    results.push({ name: `${current} / ${name}`, ok: true });
    console.log(`  PASS  ${name}`);
    return v;
  } catch (e) {
    const msg = e?.message ?? String(e);
    results.push({ name: `${current} / ${name}`, ok: false, msg });
    console.log(`  FAIL  ${name}\n        ${msg.split('\n').join('\n        ')}`);
    throw Object.assign(new Error('abort'), { aborted: true });
  }
}
async function section(name, fn) {
  current = name;
  console.log(`\n== ${name}`);
  try { await fn(); } catch (e) { if (!e.aborted) { results.push({ name: `${name} / (excepción)`, ok: false, msg: e.stack }); console.log(`  FAIL  excepción: ${e.stack}`); } }
}

// rpc como la app: devuelve data o lanza con code/message.
async function rpc(c, fn, args) {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw Object.assign(new Error(`${fn}: ${error.message}${error.code ? ` [${error.code}]` : ''}`), { pg: error });
  return data;
}
// Espera que la llamada falle y que el mensaje coincida (RideError de la app lee error.message).
async function denied(p, re, label) {
  try { await p; } catch (e) {
    if (process.env.E2E_VERBOSE) console.log(`        (${label} rechazado: ${e.message})`);
    assert.match(e.message, re, `${label}: falló con otro error`);
    return e;
  }
  assert.fail(`${label}: debía fallar y funcionó`);
}
const ok = (res, label) => { if (res.error) throw new Error(`${label}: ${res.error.message}`); return res.data; };
const NA = /not_allowed|not allowed/;

// --- Realtime: mismo join que useBroadcast (setAuth con el token + canal privado + broadcast '*'). ---
const channels = [];
async function listen(c, topic) {
  const events = [];
  const { data } = await c.auth.getSession();
  await c.realtime.setAuth(data.session.access_token);
  const ch = c.channel(topic, { config: { private: true } });
  ch.on('broadcast', { event: '*' }, (m) => events.push({ event: m.event, payload: m.payload ?? {} }));
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`canal ${topic}: sin SUBSCRIBED en ${WAIT_MS} ms`)), WAIT_MS);
    ch.subscribe((s, err) => {
      if (s === 'SUBSCRIBED') { clearTimeout(t); res(); }
      else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { clearTimeout(t); rej(new Error(`canal ${topic}: ${s} ${err?.message ?? ''}`)); }
    });
  });
  channels.push({ c, ch });
  return {
    events,
    mark: () => events.length,
    // Espera un evento nuevo (desde `from`) con ese nombre. Devuelve su payload.
    async wait(event, from = 0) {
      const end = Date.now() + WAIT_MS;
      while (Date.now() < end) {
        const e = events.slice(from).find((x) => x.event === event);
        if (e) return e.payload;
        await sleep(100);
      }
      throw new Error(`canal ${topic}: no llegó "${event}" en ${WAIT_MS} ms (llegaron: ${events.map((x) => x.event).join(', ') || 'nada'})`);
    },
  };
}

// --- Datos ---
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const O = { lat: -17.78, lng: -63.18 }; // origen
const D = { lat: -17.79, lng: -63.19 }; // destino
const DOC_TYPES = ['license', 'ci_front', 'ci_back', 'ruat', 'soat', 'inspection', 'vehicle_photo', 'selfie'];
const ymd = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
const application = (label, paths) => ({ // buildApplication() de la app
  full_name: `E2E ${label} ${run}`, ci_number: digits(7), union_member_number: `E${run}${randomInt(1000)}`,
  vehicle: { kind: 'taxi', plate: `E${digits(4)}${run.slice(0, 2).toUpperCase().replace(/[^A-Z0-9]/g, 'X')}`, brand: 'Toyota', model: 'Corolla', color: 'Blanco', year: '2018', ruat: '123456', ownership: 'owner' },
  documents: paths,
});

async function signUp(label) {
  const c = client();
  const email = `${label}-${run}@e2e.local`;
  const { data, error } = await c.auth.signUp({ email, password: 'e2e-clave-123', options: { data: { full_name: `E2E ${label} ${run}` } } });
  if (error) throw new Error(`signUp ${label}: ${error.message}`);
  assert.ok(data.session, `signUp ${label}: sin sesión (¿auth.email.enabled / enable_confirmations en config?)`);
  // El trigger solo crea el perfil vacío: el nombre lo escribe la app (profileName.ts).
  const up = await c.from('profiles').update({ full_name: `E2E ${label} ${run}` }).eq('id', data.user.id).or('full_name.is.null,full_name.eq.');
  if (up.error) throw new Error(`nombre de ${label}: ${up.error.message}`);
  return { c, uid: data.user.id, email };
}
async function makeAdmin() {
  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `admin-${run}@e2e.local`;
  const { error } = await svc.auth.admin.createUser({ email, password: 'e2e-clave-123', email_confirm: true, app_metadata: { role: 'admin' } });
  if (error) throw new Error(`createUser admin: ${error.message}`);
  const c = client();
  const r = await c.auth.signInWithPassword({ email, password: 'e2e-clave-123' });
  if (r.error) throw new Error(`login admin: ${r.error.message}`);
  return { c, uid: r.data.user.id };
}
async function uploadDocs(d) {
  const paths = {};
  for (const t of DOC_TYPES) {
    const path = `${d.uid}/${t}-${randomUUID()}.png`; // docPath() de la app
    const up = await d.c.storage.from('driver-docs').upload(path, PNG, { contentType: 'image/png', upsert: false });
    if (up.error) throw new Error(`subida driver-docs/${t}: ${up.error.message} (${up.error.statusCode ?? ''})`);
    paths[t] = path;
  }
  return paths;
}
const pendingApp = async (admin, uid) => (await rpc(admin.c, 'admin_list_driver_applications')).find((a) => a.driver_id === uid);
const approve = async (admin, uid) => {
  const a = await pendingApp(admin, uid);
  await rpc(admin.c, 'admin_set_vehicle_docs', { p_vehicle_id: a.vehicle.id, p_soat_expires_at: ymd(365), p_inspection_expires_at: ymd(365) });
  const f = await pendingApp(admin, uid);
  await rpc(admin.c, 'admin_review_driver', { p_driver_id: uid, p_approve: true, p_document_ids: f.documents.filter((x) => x.status !== 'rejected').map((x) => x.id), p_seen_updated_at: f.updated_at });
  return a.vehicle.id;
};
// Conductor aprobado completo (lo reutilizan las secciones 3 y 4).
async function onboardDriver(admin, label) {
  const d = await signUp(label);
  await rpc(d.c, 'set_my_phone', { p_phone: phone() });
  await rpc(d.c, 'submit_driver_application', { p: application(label, await uploadDocs(d)) });
  d.vehicleId = await approve(admin, d.uid);
  return d;
}
async function onboardPassenger(label) {
  const p = await signUp(label);
  await rpc(p.c, 'set_my_phone', { p_phone: phone() });
  return p;
}
const goOnline = (d, pos = O) => rpc(d.c, 'upsert_driver_location', { p_lng: pos.lng, p_lat: pos.lat, p_is_online: true });
const newRide = (p, fareCents) => rpc(p.c, 'create_ride', {
  p_origin_lng: O.lng, p_origin_lat: O.lat, p_dest_lng: D.lng, p_dest_lat: D.lat, p_origin_text: 'Plaza E2E', p_dest_text: 'Terminal E2E',
  p_offered_fare_cents: fareCents, p_passenger_count: 1, p_comment: 'e2e', p_service_kind: 'taxi',
});
const rideRow = async (c, id) => (await c.from('rides').select('id,status,driver_id,passenger_id,final_fare_cents,offered_fare_cents,cancel_reason,payment_method,vehicle_id').eq('id', id).maybeSingle()).data;

let admin, pax, drv, stranger;
const ctx = {}; // ids del viaje principal para la sección 4

// =====================================================================================================================
await section('1. Alta de usuarios, conductor y aprobación', async () => {
  admin = await step('admin local (app_metadata.role=admin) con sesión', async () => {
    const a = await makeAdmin();
    const { data } = await a.c.auth.getSession();
    const claims = JSON.parse(Buffer.from(data.session.access_token.split('.')[1], 'base64url').toString());
    assert.equal(claims.app_metadata?.role, 'admin');
    return a;
  });
  pax = await step('alta de pasajero (signUp email/clave) + perfil', async () => {
    const p = await signUp('pasajero');
    const prof = await p.c.from('profiles').select('id,full_name').eq('id', p.uid).maybeSingle();
    assert.equal(ok(prof, 'profiles').full_name, `E2E pasajero ${run}`);
    return p;
  });
  stranger = await step('alta de un tercero sin relación con el viaje', () => signUp('tercero'));
  await step('pasajero: create_ride sin teléfono -> phone_required', () => denied(newRide(pax, 1000), /phone_required/, 'create_ride'));
  await step('teléfono del pasajero (set_my_phone / get_my_phone)', async () => {
    await rpc(pax.c, 'set_my_phone', { p_phone: phone() });
    assert.match(await rpc(pax.c, 'get_my_phone'), /^591[67]\d{7}$/);
  });
  drv = await step('alta de conductor + teléfono', async () => {
    const d = await signUp('conductor');
    await rpc(d.c, 'set_my_phone', { p_phone: phone() });
    return d;
  });
  const paths = await step('conductor sube los 8 documentos a driver-docs (su carpeta)', () => uploadDocs(drv));
  await step('conductor no puede subir a la carpeta de otro', async () => {
    const up = await drv.c.storage.from('driver-docs').upload(`${pax.uid}/license-${randomUUID()}.png`, PNG, { contentType: 'image/png' });
    assert.ok(up.error, 'subió a carpeta ajena');
  });
  await step('submit_driver_application -> get_my_driver_application pendiente', async () => {
    await rpc(drv.c, 'submit_driver_application', { p: application('conductor', paths) });
    const rows = await rpc(drv.c, 'get_my_driver_application');
    assert.equal(rows[0]?.status, 'pending', JSON.stringify(rows[0]));
  });
  await step('conductor sin aprobar: get_nearby_requests rechazado', () => denied(rpc(drv.c, 'get_nearby_requests'), NA, 'get_nearby_requests'));
  const app = await step('admin_list_driver_applications lista la solicitud con 8 documentos', async () => {
    const a = await pendingApp(admin, drv.uid);
    assert.ok(a, 'no aparece');
    assert.equal(a.documents.length, 8);
    return a;
  });
  await step('aprobar sin fechas de SOAT/inspección -> documents_expired', () =>
    denied(rpc(admin.c, 'admin_review_driver', { p_driver_id: drv.uid, p_approve: true, p_document_ids: app.documents.map((d) => d.id), p_seen_updated_at: app.updated_at }), /documents_expired/, 'admin_review_driver'));
  await step('un no-admin no puede usar admin_review_driver', () => denied(rpc(pax.c, 'admin_review_driver', { p_driver_id: drv.uid, p_approve: true }), NA, 'admin_review_driver como pasajero'));
  await step('admin_set_vehicle_docs + admin_review_driver: el conductor queda approved', async () => {
    drv.vehicleId = await approve(admin, drv.uid);
    const rows = await rpc(drv.c, 'get_my_driver_application');
    assert.equal(rows[0]?.status, 'approved', JSON.stringify(rows[0]));
  });
});
if (!admin || !pax || !drv?.vehicleId || !stranger) { console.log('\nAlta fallida: no se puede seguir.'); finish(); }

// =====================================================================================================================
await section('2. Viaje completo (subasta, mensajes, link, PIN, SOS, QR, cobro, calificación)', async () => {
  const riderCh = await step('Realtime: pasajero suscrito a rider:{uid}', () => listen(pax.c, `rider:${pax.uid}`));
  const drvCh = await step('Realtime: conductor suscrito a driver:{uid}', () => listen(drv.c, `driver:${drv.uid}`));
  await step('Realtime: tercero NO puede suscribirse a rider:{uid} ajeno', () => denied(listen(stranger.c, `rider:${pax.uid}`), /CHANNEL_ERROR|TIMED_OUT|sin SUBSCRIBED/, 'canal ajeno'));
  await step('conductor en línea (upsert_driver_location)', () => goOnline(drv));
  const quote = await step('quote_fare', async () => {
    const rows = await rpc(pax.c, 'quote_fare', { p_kind: 'taxi', p_origin_lng: O.lng, p_origin_lat: O.lat, p_dest_lng: D.lng, p_dest_lat: D.lat, p_distance_m: 1800, p_duration_s: 420 });
    assert.ok(rows[0]?.fare_cents > 0, JSON.stringify(rows));
    return rows[0];
  });
  const mark0 = drvCh.mark();
  const rideId = await step('create_ride', async () => {
    const id = await newRide(pax, quote.fare_cents);
    assert.match(id, /^[0-9a-f-]{36}$/);
    return id;
  });
  await step('Realtime driver:{uid} recibe ride_requested', () => drvCh.wait('ride_requested', mark0));
  await step('get_nearby_requests lista el pedido con los campos que lee la app', async () => {
    const rows = await rpc(drv.c, 'get_nearby_requests');
    const r = rows.find((x) => x.ride_id === rideId);
    assert.ok(r, `el pedido no aparece (${rows.length} filas)`);
    for (const k of ['origin_text', 'destination_text', 'origin_lat', 'origin_lng', 'dest_lat', 'dest_lng', 'offered_fare_cents', 'passenger_count', 'distance_m', 'expires_in_s', 'service_kind', 'fare_zone', 'pickup_surcharge_cents']) {
      assert.ok(k in r, `get_nearby_requests no trae "${k}" que lee parseRequest`);
    }
  });
  ctx.rideId = rideId;
  const m1 = riderCh.mark();
  const offer1 = await step('make_offer', () => rpc(drv.c, 'make_offer', { p_ride_id: rideId, p_price_cents: quote.fare_cents }));
  await step('Realtime rider:{uid} recibe offer_made', () => riderCh.wait('offer_made', m1));
  await step('get_ride_offers trae los campos que lee la app', async () => {
    const rows = await rpc(pax.c, 'get_ride_offers', { p_ride_id: rideId });
    const o = rows.find((x) => x.offer_id === offer1);
    assert.ok(o, JSON.stringify(rows));
    for (const k of ['offer_id', 'price_cents', 'expires_at', 'driver_full_name', 'rating_avg', 'rating_count', 'union_member_number', 'vehicle_kind', 'ownership', 'vehicle_brand', 'vehicle_model', 'vehicle_color', 'vehicle_plate', 'soat_valid', 'inspection_valid', 'ruat_registered']) {
      assert.ok(k in o, `get_ride_offers no trae "${k}" que lee getRideOffers`);
    }
  });
  const m2 = drvCh.mark();
  await step('raise_ride_fare sube la tarifa (+200) y re-notifica al conductor', async () => {
    await rpc(pax.c, 'raise_ride_fare', { p_ride_id: rideId, p_fare_cents: quote.fare_cents + 200 });
    assert.equal((await rideRow(pax.c, rideId)).offered_fare_cents, quote.fare_cents + 200);
    await drvCh.wait('ride_requested', m2);
  });
  const offer2 = await step('segunda oferta del conductor a la tarifa subida', async () => {
    const id = await rpc(drv.c, 'make_offer', { p_ride_id: rideId, p_price_cents: quote.fare_cents + 200 });
    const rows = await rpc(pax.c, 'get_ride_offers', { p_ride_id: rideId });
    assert.ok(rows.some((o) => o.offer_id === id), 'la oferta nueva no aparece');
    return id;
  });
  await step('un tercero no lee viaje, ofertas ni puede aceptar ni compartir', async () => {
    assert.equal(ok(await stranger.c.from('rides').select('id').eq('id', rideId), 'rides').length, 0, 'el tercero lee el viaje');
    await denied(rpc(stranger.c, 'get_ride_offers', { p_ride_id: rideId }), NA, 'get_ride_offers ajeno');
    await denied(rpc(stranger.c, 'accept_offer', { p_offer_id: offer2 }), /./, 'accept_offer ajeno');
    await denied(rpc(stranger.c, 'create_trip_share', { p_ride_id: rideId }), /./, 'create_trip_share ajeno');
  });
  const m3 = riderCh.mark(), m3d = drvCh.mark();
  await step('accept_offer', async () => {
    assert.equal(await rpc(pax.c, 'accept_offer', { p_offer_id: offer2 }), rideId);
    const r = await rideRow(pax.c, rideId);
    assert.equal(r.status, 'assigned'); assert.equal(r.driver_id, drv.uid);
  });
  await step('Realtime: rider recibe ride_assigned y driver recibe offer_accepted', async () => {
    await riderCh.wait('ride_assigned', m3); await drvCh.wait('offer_accepted', m3d);
  });
  const tripP = await step('Realtime: pasajero suscrito a trip:{ride_id}', () => listen(pax.c, `trip:${rideId}`));
  await step('Realtime: conductor suscrito a trip:{ride_id}', () => listen(drv.c, `trip:${rideId}`));
  await step('Realtime: tercero NO puede suscribirse a trip:{ride_id}', () => denied(listen(stranger.c, `trip:${rideId}`), /CHANNEL_ERROR|TIMED_OUT|sin SUBSCRIBED/, 'trip ajeno'));
  await step('el pasajero ve conductor y vehículo por RLS (useTripDriver)', async () => {
    const vid = (await rideRow(pax.c, rideId)).vehicle_id;
    const [p, d, v] = await Promise.all([
      pax.c.from('profiles').select('full_name,rating_avg').eq('id', drv.uid).maybeSingle(),
      pax.c.from('drivers').select('union_member_number').eq('profile_id', drv.uid).maybeSingle(),
      pax.c.from('vehicles').select('brand,model,color,plate,kind').eq('id', vid).maybeSingle(),
    ]);
    assert.ok(ok(p, 'profiles') && ok(d, 'drivers') && ok(v, 'vehicles'), `faltan datos: ${JSON.stringify({ p: p.data, d: d.data, v: v.data })}`);
  });
  await step('get_ride_contact (teléfono de la contraparte, ambos sentidos)', async () => {
    assert.match((await rpc(pax.c, 'get_ride_contact', { p_ride_id: rideId }))[0].phone, /^591/);
    assert.match((await rpc(drv.c, 'get_ride_contact', { p_ride_id: rideId }))[0].phone, /^591/);
  });
  await step('GPS: upsert_driver_location llega a trip:{ride_id} como "pos"', async () => {
    await sleep(5500); // el servidor ignora latidos de menos de 5 s
    const mp = tripP.mark();
    await rpc(drv.c, 'upsert_driver_location', { p_lng: O.lng + 0.0003, p_lat: O.lat, p_heading: 90, p_speed: 6, p_is_online: true });
    const pl = await tripP.wait('pos', mp);
    assert.ok(typeof pl.lat === 'number' && typeof pl.lng === 'number' && typeof pl.at === 'string', `payload pos: ${JSON.stringify(pl)}`);
  });
  const mm = riderCh.mark(), mmd = drvCh.mark();
  await step('send_ride_message conductor -> pasajero (+ ride_message en rider:)', async () => {
    await rpc(drv.c, 'send_ride_message', { p_ride_id: rideId, p_code: 'arriving', p_client_id: randomUUID() });
    await riderCh.wait('ride_message', mm);
  });
  await step('send_ride_message pasajero -> conductor (+ ride_message en driver:)', async () => {
    await sleep(1200);
    await rpc(pax.c, 'send_ride_message', { p_ride_id: rideId, p_code: 'at_door', p_client_id: randomUUID() });
    await drvCh.wait('ride_message', mmd);
  });
  await step('ride_messages legible por ambos (select de la app); el tercero no ve ni envía', async () => {
    const sel = (c) => c.from('ride_messages').select('id,sender_id,code,created_at').eq('ride_id', rideId).order('created_at', { ascending: false }).limit(40);
    assert.equal(ok(await sel(pax.c), 'pax').length, 2); assert.equal(ok(await sel(drv.c), 'drv').length, 2);
    assert.equal(ok(await sel(stranger.c), 'stranger').length, 0);
    await denied(rpc(stranger.c, 'send_ride_message', { p_ride_id: rideId, p_code: 'at_door', p_client_id: randomUUID() }), NA, 'mensaje ajeno');
  });
  const token = await step('create_trip_share (pasajero)', async () => {
    const t = await rpc(pax.c, 'create_trip_share', { p_ride_id: rideId });
    assert.match(t, /^[0-9a-f]{32}$/);
    ctx.token = t;
    return t;
  });
  await step('get_shared_trip SIN sesión (cliente anon) y sin exponer uids', async () => {
    const t = await rpc(client(), 'get_shared_trip', { p_token: token });
    assert.ok(t && typeof t === 'object', JSON.stringify(t));
    assert.equal(JSON.stringify(t).includes(pax.uid), false, 'el link público expone el uid del pasajero');
    assert.equal(JSON.stringify(t).includes(drv.uid), false, 'el link público expone el uid del conductor');
  });
  const m4 = riderCh.mark(), m4t = tripP.mark();
  await step('driver_arrived (+ eventos en rider: y trip:)', async () => {
    await rpc(drv.c, 'driver_arrived', { p_ride_id: rideId });
    await riderCh.wait('driver_arrived', m4); await tripP.wait('driver_arrived', m4t);
  });
  const pin = await step('get_my_ride_pin (pasajero); el tercero no', async () => {
    const p = await rpc(pax.c, 'get_my_ride_pin', { p_ride_id: rideId });
    assert.match(p, /^\d{4}$/);
    await denied(rpc(stranger.c, 'get_my_ride_pin', { p_ride_id: rideId }), /./, 'pin ajeno');
    return p;
  });
  await step('start_ride con PIN malo -> {ok:false, invalid_pin, attempts_left}', async () => {
    const r = await rpc(drv.c, 'start_ride', { p_ride_id: rideId, p_pin: pin === '0000' ? '1111' : '0000' });
    assert.equal(r.ok, false); assert.equal(r.error, 'invalid_pin'); assert.equal(typeof r.attempts_left, 'number');
    assert.equal((await rideRow(pax.c, rideId)).status, 'driver_arrived');
  });
  const m5 = riderCh.mark(), m5t = tripP.mark();
  await step('start_ride con PIN bueno (+ ride_started en rider: y trip:)', async () => {
    const r = await rpc(drv.c, 'start_ride', { p_ride_id: rideId, p_pin: pin });
    assert.equal(r.ok, true, JSON.stringify(r));
    await riderCh.wait('ride_started', m5); await tripP.wait('ride_started', m5t);
    assert.equal((await rideRow(pax.c, rideId)).status, 'in_progress');
  });
  const adminCh = await step('Realtime: admin suscrito a admin:sos', () => listen(admin.c, 'admin:sos'));
  const sosMark = adminCh.mark();
  const sosId = randomUUID();
  await step('trigger_sos (pasajero, en viaje) idempotente por client_event_id', async () => {
    const a = await rpc(pax.c, 'trigger_sos', { p_lng: O.lng, p_lat: O.lat, p_client_event_id: sosId, p_ride_id: rideId });
    const b = await rpc(pax.c, 'trigger_sos', { p_lng: O.lng, p_lat: O.lat, p_client_event_id: sosId, p_ride_id: rideId });
    assert.equal(a, b, 'reintentar el mismo client_event_id duplicó el SOS');
  });
  await step('Realtime admin:sos recibe "sos"', () => adminCh.wait('sos', sosMark));
  await step('admin_list_sos lista la alerta, admin_resolve_sos la cierra; un no-admin no puede', async () => {
    const rows = await rpc(admin.c, 'admin_list_sos', { p_only_open: false });
    const s = rows.find((x) => x.ride_id === rideId);
    assert.ok(s, `no aparece (${rows.length} alertas)`);
    assert.equal(s.handled_at, null);
    await denied(rpc(pax.c, 'admin_list_sos', { p_only_open: false }), NA, 'admin_list_sos pasajero');
    ctx.sosId = s.id;
    await rpc(admin.c, 'admin_resolve_sos', { p_sos_id: s.id });
    const after = (await rpc(admin.c, 'admin_list_sos', { p_only_open: false })).find((x) => x.id === s.id);
    assert.ok(after.handled_at, 'admin_resolve_sos no marcó handled_at');
    assert.equal((await rpc(admin.c, 'admin_list_sos', { p_only_open: true })).some((x) => x.id === s.id), false);
  });
  const qrPath = `${drv.uid}/${randomUUID()}.png`;
  await step('QR: el conductor lo sube a driver-qr y set_my_qr', async () => {
    const up = await drv.c.storage.from('driver-qr').upload(qrPath, PNG, { contentType: 'image/png', upsert: false });
    if (up.error) throw new Error(`subida driver-qr: ${up.error.message}`);
    await rpc(drv.c, 'set_my_qr', { p_path: qrPath });
    assert.equal((await rpc(drv.c, 'get_my_qr'))[0]?.path, qrPath);
  });
  await step('QR: get_ride_qr + descarga por el pasajero; el tercero no', async () => {
    const path = await rpc(pax.c, 'get_ride_qr', { p_ride_id: rideId });
    assert.equal(path, qrPath);
    const dl = await pax.c.storage.from('driver-qr').download(path);
    if (dl.error) throw new Error(`descarga QR por el pasajero: ${dl.error.message}`);
    assert.equal(Buffer.from(await dl.data.arrayBuffer()).equals(PNG), true, 'bytes distintos');
    assert.equal(await rpc(stranger.c, 'get_ride_qr', { p_ride_id: rideId }).catch(() => null), null, 'el tercero obtuvo la ruta del QR');
    assert.ok((await stranger.c.storage.from('driver-qr').download(path)).error, 'el tercero descargó el QR');
  });
  const m6 = riderCh.mark(), m6t = tripP.mark();
  await step('complete_ride (+ ride_completed en rider: y trip:)', async () => {
    await rpc(drv.c, 'complete_ride', { p_ride_id: rideId });
    await riderCh.wait('ride_completed', m6); await tripP.wait('ride_completed', m6t);
    const r = await rideRow(drv.c, rideId);
    assert.equal(r.status, 'completed'); assert.equal(r.final_fare_cents, quote.fare_cents + 200);
  });
  await step('confirm_payment (el conductor declara qr); el pasajero no puede', async () => {
    await denied(rpc(pax.c, 'confirm_payment', { p_ride_id: rideId, p_method: 'qr' }), /./, 'confirm_payment pasajero');
    await rpc(drv.c, 'confirm_payment', { p_ride_id: rideId, p_method: 'qr' });
    assert.equal((await rideRow(drv.c, rideId)).payment_method, 'qr');
  });
  await step('rate_ride por el pasajero y por el conductor; el tercero no', async () => {
    await rpc(pax.c, 'rate_ride', { p_ride_id: rideId, p_stars: 5, p_comment: 'bien' });
    await rpc(drv.c, 'rate_ride', { p_ride_id: rideId, p_stars: 4 });
    const mine = await pax.c.from('ratings').select('stars').eq('ride_id', rideId).eq('rater_id', pax.uid).maybeSingle();
    assert.equal(ok(mine, 'ratings').stars, 5);
    await denied(rpc(stranger.c, 'rate_ride', { p_ride_id: rideId, p_stars: 1 }), /./, 'rate_ride ajeno');
  });
  await step('historial (select de useTrips) para pasajero y conductor', async () => {
    const hist = (c, col, uid) => c.from('rides').select('id,status,origin_text,destination_text,final_fare_cents,completed_at,cancelled_at,cancel_reason,driver_id,vehicle_id,created_at')
      .eq(col, uid).in('status', ['completed', 'cancelled_passenger', 'cancelled_driver']).order('created_at', { ascending: false }).limit(50);
    assert.ok(ok(await hist(pax.c, 'passenger_id', pax.uid), 'hist pax').some((r) => r.id === rideId && r.status === 'completed'));
    assert.ok(ok(await hist(drv.c, 'driver_id', drv.uid), 'hist drv').some((r) => r.id === rideId));
  });
  await step('la calificación del pasajero llega al promedio del conductor (profiles.rating_avg)', async () => {
    const p = ok(await pax.c.from('profiles').select('rating_avg').eq('id', drv.uid).maybeSingle(), 'rating');
    assert.equal(Number(p.rating_avg), 5, `rating_avg del conductor = ${p.rating_avg}`);
  });
});

// =====================================================================================================================
await section('3. Cancelaciones, idempotencia y retiro de oferta', async () => {
  const { p, d } = await step('pasajero 2 y conductor aprobado 2 en línea', async () => {
    const out = { p: await onboardPassenger('pasajero2'), d: await onboardDriver(admin, 'conductor2') };
    await goOnline(out.d);
    return out;
  });
  const fare = 1500;
  await step('cancelación del pasajero con viaje asignado (+ ride_cancelled al conductor) y cancel_ride repetido', async () => {
    const rid = await newRide(p, fare);
    await rpc(p.c, 'accept_offer', { p_offer_id: await rpc(d.c, 'make_offer', { p_ride_id: rid, p_price_cents: fare }) });
    const dch = await listen(d.c, `driver:${d.uid}`);
    const mk = dch.mark();
    await rpc(p.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'cambié de idea' });
    assert.equal((await rideRow(p.c, rid)).status, 'cancelled_passenger');
    await dch.wait('ride_cancelled', mk);
    await rpc(p.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'otra vez' }); // idempotente: no lanza
    const r = await rideRow(p.c, rid);
    assert.equal(r.status, 'cancelled_passenger'); assert.equal(r.cancel_reason, 'cambié de idea', 'el 2º cancel_ride pisó el motivo');
  });
  await step('cancelación del conductor con viaje asignado (+ ride_cancelled al pasajero) y repetida', async () => {
    const rid = await newRide(p, fare);
    await rpc(p.c, 'accept_offer', { p_offer_id: await rpc(d.c, 'make_offer', { p_ride_id: rid, p_price_cents: fare }) });
    const rch = await listen(p.c, `rider:${p.uid}`);
    const mk = rch.mark();
    await rpc(d.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'problema mecánico' });
    assert.equal((await rideRow(d.c, rid)).status, 'cancelled_driver');
    await rch.wait('ride_cancelled', mk);
    await rpc(d.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'repetido' });
    assert.equal((await rideRow(d.c, rid)).status, 'cancelled_driver');
  });
  await step('cancelación del pasajero sin conductor (requested) y repetida', async () => {
    const rid = await newRide(p, fare);
    await rpc(p.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'nadie ofertó' });
    assert.equal((await rideRow(p.c, rid)).status, 'cancelled_passenger');
    await rpc(p.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'nadie ofertó' });
  });
  await step('cancel_ride de un tercero se rechaza y no cambia el viaje', async () => {
    const rid = await newRide(p, fare);
    await denied(rpc(stranger.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'x' }), /./, 'cancel_ride ajeno');
    assert.equal((await rideRow(p.c, rid)).status, 'requested');
    await rpc(p.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'fin' });
  });
  await step('withdraw_offer retira la oferta; la retirada ya no se acepta; el pedido sigue abierto', async () => {
    const rid = await newRide(p, fare);
    const offer = await rpc(d.c, 'make_offer', { p_ride_id: rid, p_price_cents: fare });
    await denied(rpc(stranger.c, 'withdraw_offer', { p_offer_id: offer }), /./, 'withdraw_offer ajeno');
    await rpc(d.c, 'withdraw_offer', { p_offer_id: offer });
    assert.equal((await rpc(p.c, 'get_ride_offers', { p_ride_id: rid })).some((o) => o.offer_id === offer), false, 'la oferta retirada sigue visible');
    await denied(rpc(p.c, 'accept_offer', { p_offer_id: offer }), /./, 'accept_offer de oferta retirada');
    assert.equal((await rideRow(p.c, rid)).status, 'requested');
    await rpc(p.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'fin' });
  });
  await step('withdraw_offer de una oferta ya aceptada -> offer_accepted', async () => {
    const rid = await newRide(p, fare);
    const offer = await rpc(d.c, 'make_offer', { p_ride_id: rid, p_price_cents: fare });
    await rpc(p.c, 'accept_offer', { p_offer_id: offer });
    await denied(rpc(d.c, 'withdraw_offer', { p_offer_id: offer }), /offer_accepted/, 'withdraw_offer aceptada');
    await rpc(p.c, 'cancel_ride', { p_ride_id: rid, p_reason: 'fin' });
  });
});

// =====================================================================================================================
await section('4. Lecturas y RPC auxiliares tal como las pide la app (viaje principal ya terminado)', async () => {
  const { rideId, sosId, token } = ctx;
  if (!rideId) throw Object.assign(new Error('sin viaje principal'), { aborted: true });
  await step('useActiveRide: select COLS del pasajero (useRide.ts)', async () => {
    const COLS = 'id,status,service_kind,offered_fare_cents,final_fare_cents,origin_text,destination_text,origin,destination,passenger_count,comment,driver_id,vehicle_id,created_at,expires_at,completed_at,cancel_reason';
    const d = ok(await pax.c.from('rides').select(COLS).eq('passenger_id', pax.uid).order('created_at', { ascending: false }).limit(1).maybeSingle(), 'rides COLS');
    assert.equal(d.id, rideId); assert.ok(d.origin && d.destination, 'origin/destination vacíos');
  });
  await step('useDriverRide: select RIDE_COLS del conductor, viaje abierto y último (useDriver.ts)', async () => {
    const RIDE_COLS = 'id,status,passenger_id,origin,destination,origin_text,destination_text,offered_fare_cents,final_fare_cents,completed_at,cancel_reason';
    const mine = () => drv.c.from('rides').select(RIDE_COLS).eq('driver_id', drv.uid);
    ok(await mine().in('status', ['assigned', 'driver_arrived', 'in_progress']).order('assigned_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle(), 'abierto');
    assert.equal(ok(await mine().order('created_at', { ascending: false }).limit(1).maybeSingle(), 'último').id, rideId);
  });
  await step('driver-offer: ride_offers propias del conductor (useDriver.ts)', async () => {
    ok(await drv.c.from('ride_offers').select('id,ride_id,price_cents,created_at,expires_at').eq('driver_id', drv.uid).eq('status', 'active').order('created_at', { ascending: false }).limit(1).maybeSingle(), 'ride_offers');
  });
  await step('ganancias: select de viajes completados con payment_method (useDriver.ts)', async () => {
    const since = new Date(Date.now() - 31 * 864e5).toISOString();
    const rows = ok(await drv.c.from('rides').select('id,origin_text,destination_text,final_fare_cents,completed_at,payment_method').eq('driver_id', drv.uid).eq('status', 'completed').gte('completed_at', since).order('completed_at', { ascending: false }).limit(1000), 'ganancias');
    assert.equal(rows.find((r) => r.id === rideId)?.payment_method, 'qr');
  });
  await step('getMyName (profiles.full_name) y app_config.long_stop_s', async () => {
    assert.match(ok(await drv.c.from('profiles').select('full_name').eq('id', drv.uid).maybeSingle(), 'profiles').full_name, /E2E conductor/);
    assert.equal(typeof ok(await pax.c.from('app_config').select('long_stop_s').limit(1).maybeSingle(), 'app_config').long_stop_s, 'number');
  });
  await step('contacto de confianza: set/get/clear y admin_get_sos_contact', async () => {
    await rpc(pax.c, 'set_my_trusted_contact', { p_name: 'Mamá', p_phone: '71234567' });
    const c = (await rpc(pax.c, 'get_my_trusted_contact'))[0];
    assert.equal(c.name, 'Mamá'); assert.match(c.phone, /^591/);
    const a = (await rpc(admin.c, 'admin_get_sos_contact', { p_sos_id: sosId }))[0];
    assert.equal(a?.name, 'Mamá');
    await rpc(pax.c, 'clear_my_trusted_contact');
    assert.equal((await rpc(pax.c, 'get_my_trusted_contact')).length, 0);
  });
  await step('push: register_push_token / unregister_push_token (android)', async () => {
    const t = `ExponentPushToken[e2e${run}${digits(6)}]`;
    await rpc(drv.c, 'register_push_token', { p_token: t, p_platform: 'android' });
    await rpc(drv.c, 'unregister_push_token', { p_token: t });
  });
  await step('QR: get_my_qr tras el viaje; clear_my_qr lo quita y el pasajero ya no lo obtiene', async () => {
    await rpc(drv.c, 'clear_my_qr');
    assert.equal((await rpc(drv.c, 'get_my_qr'))[0]?.path ?? null, null);
    assert.equal(await rpc(pax.c, 'get_ride_qr', { p_ride_id: rideId }), null);
  });
  await step('revoke_trip_shares: el link deja de funcionar (get_shared_trip -> null); un ajeno no revoca', async () => {
    await denied(rpc(stranger.c, 'revoke_trip_shares', { p_ride_id: rideId }), /./, 'revoke ajeno');
    await rpc(pax.c, 'revoke_trip_shares', { p_ride_id: rideId });
    assert.equal(await rpc(client(), 'get_shared_trip', { p_token: token }), null);
  });
});

finish();

function finish() {
  for (const { c, ch } of channels) { try { c.removeChannel(ch); } catch { /* cierre best-effort */ } }
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} pasos OK`);
  for (const f of fail) console.log(`FAIL: ${f.name}\n      ${(f.msg ?? '').split('\n')[0]}`);
  process.exit(fail.length ? 1 : 0);
}
