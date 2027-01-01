// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/tourCore.check.mjs
import assert from 'node:assert/strict';

import { CARD_MIN, holeFrom, nextStep, placeCard, toursFrom } from '../tourCore.ts';

// Estado viejo o dañado: nada visto.
for (const v of [undefined, null, 'x', 1, true, []]) assert.deepEqual(toursFrom(v), {});
assert.deepEqual(toursFrom({ 'driver-home': true }), { 'driver-home': true });

assert.equal(nextStep(0, 4), 1);
assert.equal(nextStep(3, 4), null);
assert.equal(nextStep(0, 1), null);

assert.equal(holeFrom({ x: 0, y: 0, width: 0, height: 40 }, { x: 0, y: 0 }, 4), null);
assert.equal(holeFrom({ x: 0, y: 0, width: 40, height: NaN }, { x: 0, y: 0 }, 4), null);
assert.deepEqual(holeFrom({ x: 16, y: 500, width: 100, height: 60 }, { x: 0, y: 24 }, 4), { x: 12, y: 472, width: 108, height: 68 });

const insets = { top: 24, bottom: 48 };
const hole = (y, height = 60) => ({ x: 10, y, width: 340, height });
// Hueco abajo: la tarjeta va arriba, pegada al hueco.
assert.deepEqual(placeCard(hole(500), 200, 800, insets, 12), { top: 288, maxHeight: 452, side: 'above' });
// Hueco arriba (botón Perfil): va debajo.
assert.deepEqual(placeCard(hole(40, 48), 200, 800, insets, 12), { top: 100, maxHeight: 640, side: 'below' });
// Sin hueco: centrada.
assert.deepEqual(placeCard(null, 200, 800, insets, 12), { top: 288, maxHeight: 704, side: null });
// Letra grande que no entra en ningún lado entero: el lado con más sitio, recortada y desplazable.
const tight = placeCard(hole(400), 600, 800, insets, 12);
assert.equal(tight.side, 'above');
assert.equal(tight.maxHeight, 352);
assert.equal(tight.top, 36);
// Sin sitio usable: tapa parte del hueco pero queda dentro de los insets.
const none = placeCard(hole(150, 300), 500, 500, insets, 12);
assert.equal(none.side, null);
assert.ok(none.maxHeight >= CARD_MIN && none.top >= insets.top && none.top + Math.min(500, none.maxHeight) <= 500 - insets.bottom);

console.log('tourCore.check ok');
