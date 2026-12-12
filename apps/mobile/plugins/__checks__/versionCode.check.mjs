// Ejecutar (desde apps/mobile): node --experimental-strip-types plugins/__checks__/versionCode.check.mjs
import assert from 'node:assert/strict';

import { parseVersionCode } from '../../app.config.ts';

assert.equal(parseVersionCode(undefined), undefined);
assert.equal(parseVersionCode(''), undefined);
assert.equal(parseVersionCode('1042'), 1042);
assert.equal(parseVersionCode('2100000000'), 2100000000);
for (const bad of ['0', '-1', '1.5', 'abc', '01', '2100000001', ' 5']) assert.throws(() => parseVersionCode(bad), /inválido/, bad);
console.log('versionCode.check OK');
