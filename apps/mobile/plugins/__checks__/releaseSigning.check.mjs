// Ejecutar (desde apps/mobile): node plugins/__checks__/releaseSigning.check.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { applyReleaseSigning } = createRequire(import.meta.url)('../withReleaseSigning.js');

const SAMPLE = `android {
    signingConfigs {
        debug { storeFile file('debug.keystore') }
    }
    buildTypes {
        release { signingConfig signingConfigs.debug }
    }
}
`;

const once = applyReleaseSigning(SAMPLE);
assert.ok(once.startsWith(SAMPLE.trimEnd()), 'la plantilla original queda intacta');
assert.equal(applyReleaseSigning(once), once, 'idempotente');
assert.equal(applyReleaseSigning(applyReleaseSigning(once)), once);
assert.equal(once.split('>>> vyro-release-signing').length - 1, 1, 'un solo bloque');
for (const v of ['VYRO_KEYSTORE_PATH', 'VYRO_KEY_ALIAS', 'VYRO_KEYSTORE_PASSWORD', 'VYRO_KEY_PASSWORD']) assert.ok(once.includes(`'${v}'`), v);
assert.ok(/throw new GradleException\(msg/.test(once), 'en CI sin clave falla');
assert.ok(!/storePassword\s+['"]/.test(once.replace(/storePassword System\.getenv/, '')), 'ninguna contraseña literal');
assert.ok(once.includes("'VYRO_SIGNING') == 'unsigned'") && /signingConfig null/.test(once), 'modo unsigned');
assert.ok(/no se combina con variables de clave/.test(once), 'unsigned + clave falla');
// Un bloque viejo/distinto se reemplaza, no se apila.
const stale = SAMPLE + '\n// >>> vyro-release-signing (viejo)\nbasura\n// <<< vyro-release-signing\n';
assert.ok(!applyReleaseSigning(stale).includes('basura'));
console.log('releaseSigning.check OK');
