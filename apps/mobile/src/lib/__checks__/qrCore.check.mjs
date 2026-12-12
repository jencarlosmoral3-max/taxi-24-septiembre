// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/qrCore.check.mjs
import assert from 'node:assert/strict';

import { canDeclareQr, fitQr, qrCap, qrState, singleFlight, DEMO_QR_PREFIX, isDemoQr, isPaymentMethod, MAX_QR_BYTES, PAYMENT_KEEP_MS, paymentFailure, prunePayments, QR_PATH_RE, qrMeta, qrPath, qrUploadErrorCode, splitByMethod, staleQrObjects } from '../qrCore.ts';
import { rideErrorMessage, GENERIC_ERROR, uuidv4 } from '../rideCore.ts';

const UID = '00000000-0000-4000-8000-0000000000c1';

// Formato: jpeg/png y 1 MB; la ruta cumple la misma regla que la política de storage y set_my_qr.
assert.equal(MAX_QR_BYTES, 1048576);
assert.deepEqual(qrMeta('image/png'), { contentType: 'image/png', ext: 'png' });
assert.deepEqual(qrMeta(undefined), { contentType: 'image/jpeg', ext: 'jpg' });
assert.equal(qrMeta('image/heic'), null);
assert.equal(qrMeta('image/webp'), null);
const id = uuidv4();
assert.match(qrPath(UID, id, 'png'), QR_PATH_RE);
assert.match(qrPath(UID, id.toUpperCase(), 'jpg'), QR_PATH_RE); // la ruta siempre en minúsculas
for (let i = 0; i < 50; i++) assert.match(qrPath(UID, uuidv4(), 'jpg'), QR_PATH_RE);
assert.doesNotMatch(`${UID}/qr.png`, QR_PATH_RE);
assert.doesNotMatch(`${UID}/${id}.jpeg`, QR_PATH_RE);

// Errores de subida -> texto de MESSAGES (nunca el genérico).
assert.equal(qrUploadErrorCode({ statusCode: 413 }), 'qr_too_large');
assert.equal(qrUploadErrorCode({ message: 'The object exceeded the maximum allowed size' }), 'qr_too_large');
assert.equal(qrUploadErrorCode({ statusCode: '403', message: 'new row violates row-level security policy' }), 'qr_forbidden');
assert.equal(qrUploadErrorCode(new Error('Network request failed')), 'qr_upload_failed');
assert.equal(qrUploadErrorCode(null), 'qr_upload_failed');
for (const c of ['qr_too_large', 'qr_forbidden', 'qr_format', 'qr_upload_failed', 'qr_load_failed', 'file_not_found']) assert.notEqual(rideErrorMessage({ message: c }), GENERIC_ERROR, c);

// Limpieza: sobra todo menos el vigente y el recién subido.
assert.deepEqual(staleQrObjects(UID, ['a.png', 'b.jpg', 'c.png'], [`${UID}/b.jpg`, null]), [`${UID}/a.png`, `${UID}/c.png`]);
assert.deepEqual(staleQrObjects(UID, [], []), []);
assert.deepEqual(staleQrObjects(UID, ['a.png'], []), [`${UID}/a.png`]); // quitar el QR: no queda nada
assert.deepEqual(staleQrObjects(UID, ['a.png', 'b.png'], null), [], 'lectura fallida (keep desconocido): no se borra nada');
assert.equal(isDemoQr(`${DEMO_QR_PREFIX}x`), true);
assert.equal(isDemoQr(`${UID}/${id}.png`), false);

// Estado del QR en el cobro: solo "none" es un null confirmado; carga y error no son "sin QR".
assert.equal(qrState({ isPending: true, isError: false, data: undefined }), 'loading');
assert.equal(qrState({ isPending: false, isError: true, data: undefined }), 'error');
assert.equal(qrState({ isPending: false, isError: false, data: null }), 'none');
assert.equal(qrState({ isPending: false, isError: true, data: { path: 'x' } }), 'ready', 'un dato en caché gana al error de una relectura');
assert.deepEqual(['loading', 'error', 'none', 'ready'].map(canDeclareQr), [true, true, false, true]);

// Tamaño del QR: crece con el espacio libre medido, se encoge si falta, con mínimo y tope.
assert.equal(qrCap(360, 20), 288);
assert.equal(qrCap(800, 20), 300);
assert.equal(fitQr(160, 62, 288), 222);
assert.equal(fitQr(222, -30, 288), 192);
assert.equal(fitQr(250, 100, 288), 288, 'tope');
assert.equal(fitQr(130, -100, 288), 120, 'mínimo legible');
assert.equal(fitQr(fitQr(160, 62, 288), 0, 288), 222, 'estable: sin espacio sobrante no cambia');

// Una ronda en vuelo: el segundo llamador espera la misma promesa, pide otra ronda y ve lo que enviaron todas.
let rondas = 0;
let suelta;
const flush = singleFlight(() => new Promise((res) => { rondas++; if (rondas === 1) suelta = () => res(false); else res(true); }));
const p1 = flush();
const p2 = flush();
assert.equal(p1, p2, 'misma promesa');
suelta();
assert.equal(await p2, true, 'el que esperó ve el envío de la segunda ronda');
assert.equal(rondas, 2);
assert.equal(await flush(), true);
assert.equal(rondas, 3, 'terminada la ronda se puede lanzar otra');
const falla = singleFlight(async () => { throw new Error('x'); });
await assert.rejects(falla());
await assert.rejects(falla(), /x/, 'tras un fallo no queda colgada');

// Cobro declarado.
assert.ok(isPaymentMethod('cash') && isPaymentMethod('qr'));
assert.ok(!isPaymentMethod('card') && !isPaymentMethod(null) && !isPaymentMethod(undefined));
const now = 1_000_000_000_000;
const q = { a: { method: 'cash', at: now - 1000 }, b: { method: 'qr', at: now - PAYMENT_KEEP_MS - 1 }, c: { method: 'x', at: now }, d: null };
assert.deepEqual(Object.keys(prunePayments(q, now)), ['a'], 'caducan a las 23 h y se descarta lo mal formado');
assert.deepEqual(prunePayments({}, now), {});
// Rechazos definitivos no se reintentan; red y servidor sí.
for (const c of ['not_allowed', 'ride_not_found', 'invalid_transition', 'invalid_input']) assert.equal(paymentFailure(c), 'drop', c);
for (const c of [null, undefined, 'algo']) assert.equal(paymentFailure(c), 'retry', String(c));

// Desglose: la suma es el total y "sin registrar" recoge lo que no tiene método.
const sp = splitByMethod([{ cents: 1000, method: 'cash' }, { cents: 2500, method: 'qr' }, { cents: 700, method: null }, { cents: 300, method: 'cash' }]);
assert.deepEqual(sp, { cash: { cents: 1300, trips: 2 }, qr: { cents: 2500, trips: 1 }, none: { cents: 700, trips: 1 } });
assert.deepEqual(splitByMethod([]), { cash: { cents: 0, trips: 0 }, qr: { cents: 0, trips: 0 }, none: { cents: 0, trips: 0 } });
console.log('qrCore.check: ok');
