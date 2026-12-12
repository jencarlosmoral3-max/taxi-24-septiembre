// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/pushCore.check.mjs
import assert from 'node:assert/strict';

import { createRegistrar, openAction, isSosRoute, startupRouteSettled, isUuid, parseKind, routeFor, suppressInForeground } from '../pushCore.ts';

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

const SOS_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
assert.equal(parseKind({ kind: 'sos', event_id: SOS_ID }), 'sos');
assert.equal(routeFor('sos', 'passenger', { kind: 'sos', event_id: SOS_ID }), `/sos/${SOS_ID}`);
assert.equal(routeFor('sos', 'driver', { event_id: SOS_ID }), `/sos/${SOS_ID}`);
assert.equal(routeFor('sos', 'driver', { event_id: '' }), null);
assert.equal(routeFor('sos', 'driver', { event_id: '../perfil' }), null); // el id llega de un dato externo: solo uuid
assert.equal(routeFor('sos', 'driver'), null);
assert.equal(isUuid(SOS_ID), true);
assert.equal(isUuid('x'), false);
assert.equal(isSosRoute('/sos/' + SOS_ID), true);
assert.equal(isSosRoute('/conductor/recoger'), false);
assert.equal(isSosRoute('/'), false);
assert.equal(startupRouteSettled('passenger', '/'), true);
assert.equal(startupRouteSettled('driver', '/'), false); // el index aún redirige a /conductor
assert.equal(startupRouteSettled('driver', '/conductor'), true);
assert.equal(startupRouteSettled('driver', '/conductor/recoger'), true);
assert.equal(startupRouteSettled('passenger', '/registro'), false);
assert.equal(startupRouteSettled('driver', '/registro'), false);
assert.equal(startupRouteSettled('passenger', '/login'), false);
for (const p of ['/', '/sos/' + SOS_ID, '/viaje/esperando', '/conductor']) assert.equal(suppressInForeground('sos', p), false); // nunca se oculta
assert.equal(suppressInForeground('offer_received', '/viaje/esperando'), true);
assert.equal(suppressInForeground('offer_received', '/perfil'), false);
assert.equal(suppressInForeground(null, '/viaje/esperando'), false);
let sent = [];
let fail = true;
const r = createRegistrar(async (t) => {
  sent.push(t);
  if (fail) throw new Error('rpc');
});
await assert.rejects(r.register('u1', 'a'));
assert.equal(r.current(), null); // error: no queda marcado, reintenta
fail = false;
await Promise.all([r.register('u1', 'a'), r.register('u1', 'a')]);
await r.register('u1', 'a');
assert.deepEqual(sent, ['a', 'a']); // reintento + una sola vez
await r.register('u1', 'b');
assert.deepEqual(sent, ['a', 'a', 'b']);
await r.register('u2', 'b'); // otra cuenta con el mismo token: se registra de nuevo
assert.deepEqual(sent, ['a', 'a', 'b', 'b']);
r.reset();
await r.register('u2', 'b');
assert.equal(sent.length, 5);

// stop() espera el vuelo en curso y bloquea los nuevos
let release;
const r2 = createRegistrar((t) => (t === 'x' ? new Promise((res) => (release = res)) : Promise.resolve()));
const pending = r2.register('u', 'x');
const stopping = r2.stop();
release();
await Promise.all([pending, stopping]);
assert.equal(r2.current(), 'x');
await r2.register('u', 'y');
assert.equal(r2.current(), 'x'); // detenido: no registra
r2.reset();
await r2.register('u', 'y');
assert.equal(r2.current(), 'y');

// dos vuelos con tokens distintos: stop() espera ambos (también si uno falla)
const done = [];
const rel = {};
const r3 = createRegistrar((t) => new Promise((res, rej) => (rel[t] = { res: () => (done.push(t), res()), rej: () => (done.push(t), rej(new Error('x'))) })));
const p1 = r3.register('u', 't1');
const p2 = r3.register('u', 't2');
const stop3 = r3.stop().then(() => done.push('stop'));
rel.t1.res();
await p1;
await Promise.resolve();
assert.ok(!done.includes('stop')); // t2 sigue en vuelo
rel.t2.rej();
await assert.rejects(p2);
await stop3;
assert.deepEqual(done, ['t1', 't2', 'stop']);
// stop() aborta los vuelos colgados al inicio y el token a dar de baja sigue disponible
const sig = [];
const r5 = createRegistrar((t, s) => new Promise((_, rej) => (sig.push(s), s.addEventListener('abort', () => rej(new Error('abort'))))));
r5.register('u', 'k').catch(() => {});
const known5 = r5.current();
await r5.stop();
assert.equal(sig[0].aborted, true);
assert.equal(known5, 'k'); // lo capturado antes de stop(): el vuelo abortado limpia current()
assert.equal(r5.current(), null);

// reset() aborta los vuelos colgados (cierre de sesión lento) y los nuevos usan una señal fresca
const signals = [];
const r4 = createRegistrar((t, signal) => (signals.push(signal), new Promise(() => {})));
r4.register('u', 'z').catch(() => {});
assert.equal(signals[0].aborted, false);
r4.reset();
assert.equal(signals[0].aborted, true);
r4.register('u2', 'z').catch(() => {});
assert.equal(signals[1].aborted, false);
console.log('pushCore ok');

// Mensajes rápidos: el destinatario es el rol contrario a `from`
assert.equal(parseKind({ kind: 'ride_message', ride_id: 'r', from: 'driver' }), 'ride_message');
assert.equal(routeFor('ride_message', 'passenger', { from: 'driver' }), '/viaje/en-camino');
assert.equal(routeFor('ride_message', 'driver', { from: 'passenger' }), '/conductor/recoger');
assert.equal(routeFor('ride_message', 'driver', { from: 'driver' }), null);
assert.equal(routeFor('ride_message', 'passenger', { from: 'passenger' }), null);
assert.equal(routeFor('ride_message', 'passenger', {}), null);
assert.equal(routeFor('ride_message', 'driver'), null);
// solo se oculta en la pantalla del destinatario (según `from`)
assert.equal(suppressInForeground('ride_message', '/viaje/en-camino', { from: 'driver' }), true);
assert.equal(suppressInForeground('ride_message', '/conductor/recoger', { from: 'passenger' }), true);
assert.equal(suppressInForeground('ride_message', '/conductor/recoger', { from: 'driver' }), false);
assert.equal(suppressInForeground('ride_message', '/viaje/en-camino', { from: 'passenger' }), false);
assert.equal(suppressInForeground('ride_message', '/viaje/en-camino'), false);
assert.equal(suppressInForeground('ride_message', '/viaje/en-camino', { from: 'constructor' }), false);
assert.equal(suppressInForeground('ride_message', '/conductor', { from: 'passenger' }), false);

// Tocar un aviso: no apilar la misma pantalla
assert.equal(openAction('/viaje/en-camino', '/viaje/en-camino'), 'stay');
assert.equal(openAction('/viaje/en-camino', '/viaje/esperando'), 'navigate');
assert.equal(openAction('/conductor/recoger', '/conductor'), 'navigate');
assert.equal(openAction(`/sos/${SOS_ID}`, `/sos/${SOS_ID}`), 'stay'); // el mismo SOS ya abierto
assert.equal(openAction(`/sos/${SOS_ID}`, '/sos/1f8fad5b-d9cb-469f-a165-70867728950e'), 'navigate'); // otro SOS: se abre
assert.equal(openAction(`/sos/${SOS_ID}`, '/'), 'navigate'); // arranque en frío: el guarda startupRouteSettled decide cuándo se llama
