// Ejecutar (desde apps/mobile): node --experimental-strip-types src/demo/__checks__/fare.check.mjs
import assert from 'node:assert/strict';

import { fareZone, minFareCents, pickupSurchargeCents, quoteFareCents } from '../fare.ts';

const plaza = { lat: -17.7834, lng: -63.1821 };
const ventura = { lat: -17.7494, lng: -63.1573 };
const viru = { lat: -17.6448, lng: -63.1354 };
const nearViru = { lat: -17.655, lng: -63.14 };
const far = { lat: -17.9, lng: -63.35 }; // fuera del radio urbano

assert.equal(fareZone(plaza, ventura), 'urban');
assert.equal(fareZone(plaza, viru), 'express');
assert.equal(fareZone(nearViru, plaza), 'express');
assert.equal(fareZone(plaza, far), 'intermunicipal');
assert.equal(fareZone(far, viru), 'express'); // el aeropuerto gana

assert.equal(minFareCents('taxi', 'urban'), 1000);
assert.equal(minFareCents('moto', 'express'), 2500);

// Viaje corto: nunca bajo el minimo.
assert.equal(quoteFareCents('taxi', plaza, ventura, 0.1), 1000);
assert.equal(quoteFareCents('moto', plaza, ventura, 0.1), 500);
// taxi urbano 5 km, 12 min: 500 + 1500 + 600 = 2600
assert.equal(quoteFareCents('taxi', plaza, ventura, 5, 12), 2600);
// sin duracion: 5 km a 25 km/h = 12 min, mismo resultado
assert.equal(quoteFareCents('taxi', plaza, ventura, 5), 2600);
// redondeo hacia arriba a Bs enteros: moto 4.3 km, 10 min = 300 + 430 + 200 = 930 -> 1000
assert.equal(quoteFareCents('moto', plaza, ventura, 4.3, 10), 1000);
assert.equal(quoteFareCents('moto', plaza, ventura, 6.05, 10), 1200); // 300+605+200=1105 -> 1200
assert.equal(quoteFareCents('moto', plaza, ventura, 5.1, 10) % 100, 0);

// Recargo de recogida.
assert.equal(pickupSurchargeCents('taxi', 'urban', 1000), 0);
assert.equal(pickupSurchargeCents('taxi', 'urban', 500), 0);
assert.equal(pickupSurchargeCents('taxi', 'urban', 1800), 300); // 0.8 km x 300 = 240 -> 300
assert.equal(pickupSurchargeCents('moto', 'urban', 1001), 100); // casi 0 -> sube a Bs 1
console.log('fare.check ok');
