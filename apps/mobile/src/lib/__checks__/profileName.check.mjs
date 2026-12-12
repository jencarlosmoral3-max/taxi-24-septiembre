// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/profileName.check.mjs
import assert from 'node:assert/strict';

import { localNameFor, profileDoneFor } from '../profileNameCore.ts';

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
console.log('profileName.check ok');
