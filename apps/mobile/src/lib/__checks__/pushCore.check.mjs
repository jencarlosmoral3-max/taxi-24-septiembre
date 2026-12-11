// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/pushCore.check.mjs
import assert from 'node:assert/strict';

import { createRegistrar, parseKind, routeFor, suppressInForeground } from '../pushCore.ts';

assert.equal(parseKind({ kind: 'ride_requested', ride_id: 'r' }), 'ride_requested');
assert.equal(parseKind({ kind: 'otro' }), null);
assert.equal(parseKind(null), null);

assert.equal(routeFor('ride_requested', 'driver'), '/conductor');
assert.equal(routeFor('ride_requested', 'passenger'), null);
assert.equal(routeFor('offer_received', 'passenger'), '/viaje/esperando');
assert.equal(routeFor('offer_accepted', 'driver'), '/conductor/recoger');
assert.equal(routeFor('driver_arrived', 'passenger'), '/viaje/en-camino');
assert.equal(routeFor('ride_cancelled', 'passenger'), '/');
assert.equal(parseKind({ kind: 'driver_approved' }), 'driver_approved');
assert.equal(routeFor('driver_approved', 'passenger'), '/');
assert.equal(routeFor('driver_rejected', 'passenger'), '/');

assert.equal(suppressInForeground('offer_received', '/viaje/esperando'), true);
assert.equal(suppressInForeground('offer_received', '/perfil'), false);
assert.equal(suppressInForeground(null, '/viaje/esperando'), false);
let sent = [];
let fail = true;
const r = createRegistrar(async (t) => {
  sent.push(t);
  if (fail) throw new Error('rpc');
});
await assert.rejects(r.register('a'));
assert.equal(r.current(), null); // error: no queda marcado, reintenta
fail = false;
await Promise.all([r.register('a'), r.register('a')]);
await r.register('a');
assert.deepEqual(sent, ['a', 'a']); // reintento + una sola vez
await r.register('b');
assert.deepEqual(sent, ['a', 'a', 'b']);
r.reset();
await r.register('b');
assert.equal(sent.length, 4);
let release;
const r2 = createRegistrar((t) => (t === 'x' ? new Promise((res) => (release = res)) : Promise.resolve()));
const pending = r2.register('x');
const stopping = r2.stop();
release();
await Promise.all([pending, stopping]);
assert.equal(r2.current(), 'x');
await r2.register('y');
assert.equal(r2.current(), 'x'); // detenido: no registra
r2.reset();
await r2.register('y');
assert.equal(r2.current(), 'y');
console.log('pushCore ok');
