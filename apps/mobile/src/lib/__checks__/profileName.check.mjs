// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/profileName.check.mjs
import assert from 'node:assert/strict';

import { localNameFor, lockedFields, profileChanges, profileDoneFor } from '../profileNameCore.ts';

assert.equal(localNameFor('A', 'A', 'Ana'), 'Ana');
assert.equal(localNameFor('B', 'A', 'Ana'), ''); // otra cuenta no hereda el nombre
assert.equal(localNameFor('A', null, 'Ana'), ''); // dato persistido sin uid: no atribuible
assert.equal(localNameFor('A', undefined, 'Ana'), '');
assert.equal(localNameFor(undefined, 'A', 'Ana'), '');
assert.equal(profileDoneFor('A', 'A', true), true); // mismo uid
assert.equal(profileDoneFor('B', 'A', true), false); // otra cuenta
assert.equal(profileDoneFor('A', null, true), false); // legado sin uid
assert.equal(profileDoneFor('A', undefined, true), false); // persistido sin la clave
assert.equal(profileDoneFor(undefined, 'A', true), false); // sin sesión
assert.equal(profileDoneFor('A', 'A', false), false);
const saved = { name: 'Ana', phone: '71234567' };
const free = lockedFields('none');
assert.deepEqual(profileChanges(saved, { name: ' Ana ', phone: '71234567' }, free), {}); // sin cambios
assert.deepEqual(profileChanges(saved, { name: 'Ana Paz', phone: '71234567' }, free), { name: 'Ana Paz' });
assert.deepEqual(profileChanges(saved, { name: 'Ana', phone: '61234567' }, free), { phone: '61234567' });
assert.deepEqual(profileChanges(saved, { name: 'Otra', phone: '61234567' }, lockedFields('approved')), {});
assert.deepEqual(profileChanges(saved, { name: 'Otra', phone: '61234567' }, lockedFields('pending')), { phone: '61234567' });
assert.deepEqual(lockedFields('suspended'), lockedFields('approved'));
assert.deepEqual(lockedFields('rejected'), { name: false, phone: false });
console.log('profileName.check ok');
