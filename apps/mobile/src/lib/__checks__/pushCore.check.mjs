// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/pushCore.check.mjs
import assert from 'node:assert/strict';

import { parseKind, routeFor, suppressInForeground } from '../pushCore.ts';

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
assert.equal(routeFor('driver_approved', 'passenger'), '/conductor');
assert.equal(routeFor('driver_rejected', 'driver'), '/conductor/pendiente');

assert.equal(suppressInForeground('offer_received', '/viaje/esperando'), true);
assert.equal(suppressInForeground('offer_received', '/perfil'), false);
assert.equal(suppressInForeground(null, '/viaje/esperando'), false);
console.log('pushCore ok');
