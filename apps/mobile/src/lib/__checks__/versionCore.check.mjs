// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/versionCore.check.mjs
import assert from 'node:assert/strict';

import { isProtectedRoute, needsUpdate } from '../versionCore.ts';

assert.equal(needsUpdate(1041, 1042), true);
assert.equal(needsUpdate(1042, 1042), false); // igual al mínimo: permitido
assert.equal(needsUpdate(2000, 1042), false);
assert.equal(needsUpdate(1, 0), false); // 0 = sin mínimo
assert.equal(needsUpdate(undefined, 1042), false); // versionCode desconocido: no bloquea
assert.equal(needsUpdate(null, 1042), false);
assert.equal(needsUpdate(1000, undefined), false); // lectura fallida: no bloquea
assert.equal(needsUpdate(1000, null), false);

for (const r of ['/viaje/tarifa', '/viaje/esperando', '/viaje/en-camino', '/viaje/en-curso', '/viaje/fin', '/conductor/esperando', '/conductor/recoger', '/conductor/en-curso', '/conductor/cobro', '/sos/abc'])
  assert.equal(isProtectedRoute(r), true, r);
for (const r of ['/', '/conductor', '/conductor/solicitud', '/conductor/registro', '/conductor/pendiente', '/conductor/ganancias', '/perfil', '/historial', '/soporte', '/sosiego'])
  assert.equal(isProtectedRoute(r), false, r);
console.log('versionCore ok');
