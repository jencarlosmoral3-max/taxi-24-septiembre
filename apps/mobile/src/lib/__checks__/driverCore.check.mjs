// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/driverCore.check.mjs
import assert from 'node:assert/strict';

import { accountEntry, draftIsForeign, pendingApplication, applicationState, heartbeatFailure, locationIntervalMs, buildApplication, DOC_TYPE, fromYmd, toYmd, docPath, driverTag, MAX_PHOTO_BYTES, offerRemainingMs, offerExpiresAtLocal, reanchorOffer, parseApplication, parseRequest, parseStartResult, photoMeta, PHOTO_KEYS, remainingM, routeAhead, summarizeEarnings, uploadErrorCode } from '../driverCore.ts';
import { rideErrorCode, rideErrorMessage, staleMinutes, GENERIC_ERROR } from '../rideCore.ts';

const UID = '11111111-2222-3333-4444-555555555555';
// Ruta de storage: misma regex que la politica de driver-docs y submit_driver_application.
const re = new RegExp(`^${UID}/[A-Za-z0-9_-]+\\.(jpg|jpeg|png|pdf)$`);
const paths = {};
for (const k of PHOTO_KEYS) {
  paths[k] = docPath(UID, k, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  assert.match(paths[k], re, k);
}
assert.equal(PHOTO_KEYS.length, 8);
assert.deepEqual(new Set(Object.values(DOC_TYPE)), new Set(['license', 'ci_front', 'ci_back', 'ruat', 'soat', 'vehicle_photo', 'selfie', 'inspection']));

const form = { name: ' Juan Perez ', ci: '1234567-1b', member: ' 118 ', ownership: 'owner', ownerName: 'ignorado', kind: 'moto', plate: 'abc-123', brand: 'Honda', model: 'XR150', color: 'Rojo', year: '2020', ruat: ' R1 ' };
const p = buildApplication(form, paths);
assert.equal(p.ci_number, '1234567-1B');
assert.equal(p.vehicle.plate, 'ABC123');
assert.equal('owner_name' in p.vehicle, false); // propietario: el backend rechaza owner_name
assert.equal(Object.keys(p.documents).length, 8);
assert.equal(buildApplication({ ...form, ownership: 'hired', ownerName: ' Ana ' }, paths).vehicle.owner_name, 'Ana');
assert.throws(() => buildApplication(form, { ...paths, selfie: undefined }), /missing_photo:selfie/);

// Fechas propuestas: partes locales (no toISOString), ausentes = sin clave.
assert.equal(toYmd(new Date(2027, 0, 5, 23, 59)), '2027-01-05');
assert.equal(buildApplication(form, paths, { soat: new Date(2027, 7, 31), inspection: null }).soat_expires_at, '2027-08-31');
assert.equal('inspection_expires_at' in buildApplication(form, paths, { soat: new Date(2027, 7, 31) }), false);
assert.equal('soat_expires_at' in p, false);
assert.equal(toYmd(fromYmd('2027-08-31')), '2027-08-31');
assert.equal(fromYmd('31/08/2027'), null);

// Lectura de la solicitud: el documento mas nuevo (primero) por tipo gana.
const app = parseApplication({
  status: 'rejected', rejected_reason: 'Foto borrosa', union_member_number: '118', ci_number: '1234567',
  vehicle: { kind: 'moto', plate: 'ABC123', brand: 'Honda', model: 'XR', color: 'Rojo', year: 2020, ruat: 'R1', ownership: 'hired', owner_name: 'Ana' },
  documents: [
    { type: 'license', storage_path: 'new.jpg', status: 'pending', reason: null },
    { type: 'license', storage_path: 'old.jpg', status: 'rejected', reason: 'x' },
    { type: 'inspection', storage_path: 'i.jpg', status: 'rejected', reason: 'vencida' },
  ],
});
assert.equal(app.documents.license.path, 'new.jpg');
assert.equal(app.documents.roseta.reason, 'vencida');
assert.equal(app.vehicle.ownerName, 'Ana');
assert.equal(applicationState(app), 'rejected');
assert.equal(applicationState(null), 'none');
assert.equal(applicationState({ ...app, status: 'pending', vehicle: null }), 'none');
assert.equal(applicationState({ ...app, status: 'approved' }), 'approved');
assert.equal(driverTag(app), 'Moto · Socio N.º 118');

const r = parseRequest({ ride_id: 'r1', origin_text: 'A', destination_text: 'B', origin_lng: -63.1, origin_lat: -17.7, dest_lng: -63.2, dest_lat: -17.8, offered_fare_cents: 1800, passenger_count: 2, comment: null, distance_m: 2400, expires_in_s: 30, service_kind: 'moto', fare_zone: 'express', pickup_surcharge_cents: 300 });
assert.equal(r.zone, 'express');
assert.equal(r.pickupSurchargeCents, 300);
assert.equal(r.origin.lat, -17.7);
assert.equal(r.expiresInS, 30);

// start_ride: 200 con ok:false es fallo; solo ok === true es exito.
assert.deepEqual(parseStartResult({ ok: true }), { ok: true });
assert.deepEqual(parseStartResult({ ok: false, error: 'invalid_pin', attempts_left: 3 }), { ok: false, error: 'invalid_pin', attemptsLeft: 3 });
assert.deepEqual(parseStartResult({ ok: false, error: 'pin_locked', attempts_left: 0 }), { ok: false, error: 'pin_locked', attemptsLeft: 0 });
assert.equal(parseStartResult(null).ok, false);
assert.equal(parseStartResult({ ok: 'true' }).ok, false);

// Errores de la solicitud en español; el match mas largo gana ('owner_name_not_allowed' contiene 'not_allowed').
for (const c of ['invalid_ci', 'invalid_plate', 'plate_taken', 'missing_documents', 'invalid_state', 'driver_offline', 'upload_failed', 'document_not_found', 'union_number_taken', 'duplicate_document', 'contact_phone_missing', 'photo_too_large', 'photo_forbidden', 'photo_quota', 'photo_format']) {
  assert.equal(rideErrorCode({ message: c }), c);
  assert.notEqual(rideErrorMessage({ message: c }), GENERIC_ERROR, c);
}
assert.equal(rideErrorCode({ message: 'owner_name_not_allowed' }), 'owner_name_not_allowed');
assert.equal(rideErrorCode({ message: 'not_allowed' }), 'not_allowed');

// Ganancias por dia local.
const now = new Date(2026, 11, 2, 15, 0).getTime();
const at = (daysAgo, h) => new Date(2026, 11, 2 - daysAgo, h, 0).getTime();
const s = summarizeEarnings(
  [
    { id: 'a', from: 'x', to: 'y', cents: 1500, at: at(0, 8) },
    { id: 'b', from: 'x', to: 'y', cents: 2000, at: at(0, 12) },
    { id: 'c', from: 'x', to: 'y', cents: 3000, at: at(1, 23) },
    { id: 'd', from: 'x', to: 'y', cents: 999, at: at(6, 1) },
    { id: 'e', from: 'x', to: 'y', cents: 777, at: at(7, 23) }, // fuera de la semana
  ],
  now,
);
assert.deepEqual(s.today, { cents: 3500, trips: 2 });
assert.deepEqual(s.week, { cents: 7499, trips: 4 });
assert.equal(s.days[1].label, 'Ayer');
assert.equal(s.days[6].label, 'Hace 6 días');
assert.deepEqual(s.todayRides.map((x) => x.id), ['b', 'a']); // el mas reciente primero
// Desglose por forma de cobro: mismos viajes que los totales; sin método = sin registrar.
const sm = summarizeEarnings([
  { id: 'a', from: 'x', to: 'y', cents: 1500, at: at(0, 8), method: 'cash' },
  { id: 'b', from: 'x', to: 'y', cents: 2000, at: at(0, 12), method: 'qr' },
  { id: 'c', from: 'x', to: 'y', cents: 3000, at: at(1, 23) },
  { id: 'd', from: 'x', to: 'y', cents: 999, at: at(7, 1), method: 'cash' }, // fuera de la semana
], now);
assert.deepEqual(sm.todaySplit, { cash: { cents: 1500, trips: 1 }, qr: { cents: 2000, trips: 1 }, none: { cents: 0, trips: 0 } });
assert.deepEqual(sm.weekSplit, { cash: { cents: 1500, trips: 1 }, qr: { cents: 2000, trips: 1 }, none: { cents: 3000, trips: 1 } });
for (const [range, split] of [['today', sm.todaySplit], ['week', sm.weekSplit]]) {
  assert.equal(split.cash.cents + split.qr.cents + split.none.cents, sm[range].cents, `${range}: el desglose suma el total`);
  assert.equal(split.cash.trips + split.qr.trips + split.none.trips, sm[range].trips);
}

const s30 = summarizeEarnings([{ id: 'e', from: 'x', to: 'y', cents: 777, at: at(7, 23) }, { id: 'f', from: 'x', to: 'y', cents: 5, at: at(30, 1) }], now, 30);
assert.deepEqual(s30.week, { cents: 777, trips: 1 }); // 30 dias: entra el de hace 7, no el de hace 30
assert.equal(s30.days.length, 30);

// Distancia restante por la ruta.
const g = [[-63.18, -17.78], [-63.18, -17.779], [-63.18, -17.778]];
assert.ok(Math.abs(remainingM(g, { lng: -63.18, lat: -17.78 }) - 222) < 3);
assert.ok(Math.abs(remainingM(g, { lng: -63.18, lat: -17.778 })) < 1);
assert.equal(remainingM([], { lng: 0, lat: 0 }), 0);
// La linea de navegacion sale de donde va el conductor: no vuelve al inicio ni al vertice que ya paso.
assert.deepEqual(routeAhead(g, { lng: g[0][0], lat: g[0][1] }), g);
const tramo = [[-63.18, -17.78], [-63.18, -17.776], [-63.17, -17.776]]; // 445 m al norte y luego al este
const sigue = routeAhead(tramo, { lng: -63.18, lat: -17.779 }); // 111 m adelante del primer vertice, que es el mas cercano
assert.ok(Math.abs(sigue[0][1] - -17.779) < 1e-9);
assert.deepEqual(sigue.slice(1), tramo.slice(1));
assert.ok(Math.abs(remainingM([tramo[0], tramo[1]], { lng: -63.18, lat: -17.779 }) - 334) < 3);
// Ida y vuelta por la misma avenida (15 m entre manos): el conductor que va de ida conserva el retorno.
const avenida = [[-63.18, -17.78], [-63.18, -17.77], [-63.17986, -17.77], [-63.17986, -17.775], [-63.17986, -17.78]];
assert.deepEqual(routeAhead(avenida, { lng: -63.18, lat: -17.775 }).slice(1), avenida.slice(1));
assert.deepEqual(routeAhead([], { lng: 0, lat: 0 }), []);

// Fotos: extension y contentType coherentes con la politica (jpg|jpeg|png), tope de 5 MB.
assert.match(docPath(UID, 'car', 'x1', 'png'), re);
assert.deepEqual(photoMeta('image/png'), { contentType: 'image/png', ext: 'png' });
assert.deepEqual(photoMeta(undefined), { contentType: 'image/jpeg', ext: 'jpg' });
assert.equal(photoMeta('image/heic'), null);
assert.equal(MAX_PHOTO_BYTES, 5242880);
// Errores de storage -> codigo.
assert.equal(uploadErrorCode({ statusCode: '413', message: 'The object exceeded the maximum allowed size' }), 'photo_too_large');
assert.equal(uploadErrorCode({ status: 403, message: 'new row violates row-level security policy' }), 'photo_forbidden');
assert.equal(uploadErrorCode({ message: 'Storage quota exceeded' }), 'photo_quota');
assert.equal(uploadErrorCode(new Error('Network request failed')), 'upload_failed');
// Vigencia de oferta con el reloj del servidor: 60 s de vida, vista hace 20 s en local.
assert.equal(offerRemainingMs(1_000_000, 1_060_000, 5_000, 25_000), 40_000);
assert.equal(offerRemainingMs(1_000_000, 1_060_000, 5_000, 99_000), 0);
assert.equal(offerExpiresAtLocal(0, 50_000), null); // vencida: no reaparece como vigente
assert.equal(offerExpiresAtLocal(40_000, 50_000), 90_000);
// Barra de oferta: el desfase de cada lectura (<= 2 s) no reinicia; una renovación real sí.
const a1 = reanchorOffer(undefined, 160_000, 100_000);
assert.deepEqual(a1, { expiresAt: 160_000, totalMs: 60_000, gen: 1 });
assert.equal(reanchorOffer(a1, 161_500, 105_000), a1);
assert.equal(reanchorOffer(a1, 158_500, 105_000), a1);
assert.deepEqual(reanchorOffer(a1, 225_000, 165_000), { expiresAt: 225_000, totalMs: 60_000, gen: 2 });
// Pedido: expires_in_s del servidor.
assert.equal(parseRequest({ ride_id: 'r', expires_in_s: 42 }).expiresInS, 42);
// Ubicacion vieja del conductor: aviso solo pasados 60 s.
assert.equal(staleMinutes(100_000, 150_000), null);
assert.equal(staleMinutes(100_000, 170_000), 1);
assert.equal(staleMinutes(100_000, 100_000 + 5 * 60_000 + 1), 5);

// Latidos: intervalo por fase y clasificacion de rechazos.
assert.equal(locationIntervalMs(false), 15000);
assert.equal(locationIntervalMs(true), 6000);
assert.equal(heartbeatFailure('not_allowed', false), 'offline');
assert.equal(heartbeatFailure('documents_expired', true), 'ignore'); // en viaje no se saca de linea
assert.equal(heartbeatFailure('implausible_location', false), 'ignore');
assert.equal(heartbeatFailure(undefined, false), 'count');
assert.equal(heartbeatFailure('network', true), 'count');
// Solicitud recién enviada: "pendiente" no es "sin solicitud" (tiene vehículo) y normaliza como el payload
const pend = pendingApplication({ name: 'A', ci: ' 123a ', member: '7', ownership: 'hired', ownerName: ' Juan ', kind: 'moto', plate: 'ab-12 c', brand: 'X', model: 'Y', color: 'rojo', year: '2020', ruat: 'r' }, { soat: new Date(2030, 0, 5) });
assert.equal(applicationState(pend), 'pending');
assert.equal(pend.ci, '123A');
assert.equal(pend.vehicle.plate, 'AB12C');
assert.equal(pend.vehicle.year, 2020);
assert.equal(pend.vehicle.ownerName, 'Juan');
assert.equal(pend.vehicle.soatExpiresAt, '2030-01-05');
assert.equal(pend.vehicle.inspectionExpiresAt, null);
console.log('driverCore.check OK');

// Borrador de otra cuenta
assert.equal(draftIsForeign('a', 'a'), false);
assert.equal(draftIsForeign('a', 'b'), true);
assert.equal(draftIsForeign(null, 'b'), false);
assert.equal(draftIsForeign(undefined, 'b'), false);
// Cuenta que entra tras una sesion caida: la misma conserva el modo; otra empieza limpia
assert.equal(accountEntry('a', 'a'), 'keep');
assert.equal(accountEntry('a', 'b'), 'reset');
assert.equal(accountEntry(null, 'b'), 'keep');
