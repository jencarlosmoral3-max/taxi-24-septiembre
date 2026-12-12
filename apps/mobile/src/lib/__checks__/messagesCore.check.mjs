// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/messagesCore.check.mjs
import assert from 'node:assert/strict';

import { codesFor, cooldownLeft, isFreshIncoming, latestIncoming, MESSAGE_TEXT, outReducer, retryable, statusLine, textOf } from '../messagesCore.ts';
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
for (let i = 0; i < 6; i++) s = outReducer(s, { type: 'add', id: String(i), code: 'outside' });
assert.equal(s.length, 3); // tope de la bandeja

// Reintento y enfriamiento
assert.equal(retryable(null), true);
assert.equal(retryable('message_rate_limited'), true);
for (const c of ['invalid_transition', 'not_allowed', 'too_many_messages', 'invalid_code', 'ride_not_found']) assert.equal(retryable(c), false);
assert.equal(cooldownLeft(null, 1000), 0);
assert.equal(cooldownLeft(1000, 3000), 3000);
assert.equal(cooldownLeft(1000, 9000), 0);

// Textos de error del servidor
assert.match(rideErrorMessage({ message: 'message_rate_limited' }), /segundos/);
assert.match(rideErrorMessage({ message: 'too_many_messages' }), /máximo/);
assert.match(rideErrorMessage({ message: 'invalid_code' }), /mensaje/i);
assert.match(rideErrorMessage({ message: 'invalid_transition' }), /cambió/); // ya existía: el viaje ya no admite mensajes
console.log('messagesCore ok');
