// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/messagesCore.check.mjs
import assert from 'node:assert/strict';

import { codesFor, incomingLine, isFreshIncoming, isRepeatCode, latestIncoming, MESSAGE_TEXT, outReducer, retryable, savedPending, statusLine, textOf } from '../messagesCore.ts';
import { rideErrorMessage } from '../rideCore.ts';

// Códigos cerrados por rol y textos
assert.deepEqual(codesFor('passenger'), ['at_door', 'coming_2min', 'cant_find_you']);
assert.deepEqual(codesFor('driver'), ['arriving', 'outside', 'traffic']);
for (const c of [...codesFor('passenger'), ...codesFor('driver')]) assert.ok(textOf(c));
assert.equal(Object.keys(MESSAGE_TEXT).length, 6);
assert.equal(textOf('hola'), null);
assert.equal(textOf('constructor'), null);
assert.equal(textOf('__proto__'), null);

// Último mensaje recibido
const r = (id, sender_id, code, created_at) => ({ id, sender_id, code, created_at });
const rows = [r('a', 'yo', 'at_door', '2026-01-01T10:00:03Z'), r('b', 'otro', 'arriving', '2026-01-01T10:00:01Z'), r('c', 'otro', 'outside', '2026-01-01T10:00:02Z'), r('d', 'otro', 'raro', '2026-01-01T10:00:09Z')];
assert.equal(latestIncoming(rows, 'yo').id, 'c'); // ignora los propios y los códigos desconocidos
assert.equal(latestIncoming([], 'yo'), null);
assert.equal(latestIncoming(undefined, 'yo'), null);

// Vibración solo ante un mensaje nuevo
assert.equal(isFreshIncoming(undefined, rows[2]), false); // sin línea base (primera carga)
assert.equal(isFreshIncoming(null, null), false);
assert.equal(isFreshIncoming(null, rows[2]), true); // la carga previa no tenía mensajes
assert.equal(isFreshIncoming('c', rows[2]), false);
assert.equal(isFreshIncoming('b', rows[2]), true);

// Bandeja: enviando -> enviado / fallido -> reintento con el mismo id
let s = outReducer([], { type: 'add', id: '1', code: 'at_door' });
assert.deepEqual(statusLine(s), { text: 'Enviando: Estoy en la puerta', kind: 'info' });
s = outReducer(s, { type: 'failed', id: '1', error: 'Sin conexión.', canRetry: true });
assert.deepEqual(statusLine(s), { text: 'No se envió: Estoy en la puerta. Sin conexión.', kind: 'error' });
assert.equal(s[0].canRetry, true);
s = outReducer(s, { type: 'retry', id: '1' });
assert.equal(s.length, 1);
assert.deepEqual([s[0].id, s[0].status, s[0].error], ['1', 'sending', undefined]);
s = outReducer(s, { type: 'sent', id: '1' });
assert.deepEqual(statusLine(s), { text: 'Enviado: Estoy en la puerta', kind: 'info' });
s = outReducer(s, { type: 'remove', id: '1' });
assert.equal(statusLine(s), null);
// La bandeja es un solo elemento: un envío nuevo descarta el fallido anterior
s = outReducer([], { type: 'add', id: 'x', code: 'outside' });
s = outReducer(s, { type: 'failed', id: 'x', error: 'Sin conexión.', canRetry: true });
s = outReducer(s, { type: 'add', id: 'y', code: 'traffic' });
assert.deepEqual(s, [{ id: 'y', code: 'traffic', status: 'sending' }]);
s = outReducer(s, { type: 'sent', id: 'otro' }); // id ajeno: sin efecto
assert.equal(s[0].status, 'sending');

// Relectura con el mismo id: el servidor sí lo guardó aunque la respuesta se perdiera
const guardado = [r('y', 'yo', 'traffic', '2026-01-01T10:00:00Z')];
assert.equal(savedPending(s, guardado), 'y'); // enviando
s = outReducer(s, { type: 'failed', id: 'y', error: 'Sin conexión.', canRetry: true });
assert.equal(savedPending(s, guardado), 'y'); // fallido
assert.equal(savedPending(s, [r('z', 'yo', 'traffic', '2026-01-01T10:00:00Z')]), null); // otro id
assert.equal(savedPending(s, undefined), null);
s = outReducer(s, { type: 'sent', id: 'y' });
assert.equal(savedPending(s, guardado), null); // ya enviado
assert.equal(savedPending([], guardado), null);

// Antigüedad del mensaje recibido
const t0 = Date.parse('2026-01-01T10:00:00Z');
const m1 = r('m', 'otro', 'arriving', '2026-01-01T10:00:00Z');
assert.equal(incomingLine('Conductor', m1, t0 + 30_000), 'Conductor: Ya estoy llegando · ahora');
assert.equal(incomingLine('Conductor', m1, t0 + 60_000), 'Conductor: Ya estoy llegando · ahora'); // 60 s exactos: aún "ahora"
assert.equal(incomingLine('Pasajero', r('m', 'otro', 'at_door', m1.created_at), t0 + 125_000), 'Pasajero: Estoy en la puerta · hace 2 min');
assert.equal(incomingLine('Conductor', m1, t0 - 5000), 'Conductor: Ya estoy llegando · ahora'); // reloj del teléfono atrasado

// Mensaje repetido con el mismo código: se anuncia aparte
assert.equal(isRepeatCode(m1, r('n', 'otro', 'arriving', '2026-01-01T10:05:00Z')), true);
assert.equal(isRepeatCode(m1, r('n', 'otro', 'outside', '2026-01-01T10:05:00Z')), false);
assert.equal(isRepeatCode(null, m1), false);

// Reintento
assert.equal(retryable(null), true);
assert.equal(retryable('message_rate_limited'), true);
for (const c of ['invalid_transition', 'not_allowed', 'too_many_messages', 'invalid_code', 'ride_not_found']) assert.equal(retryable(c), false);

// Textos de error del servidor
assert.match(rideErrorMessage({ message: 'message_rate_limited' }), /segundos/);
assert.match(rideErrorMessage({ message: 'too_many_messages' }), /máximo/);
assert.match(rideErrorMessage({ message: 'invalid_code' }), /mensaje/i);
assert.match(rideErrorMessage({ message: 'invalid_transition' }), /cambió/); // ya existía: el viaje ya no admite mensajes
console.log('messagesCore ok');
