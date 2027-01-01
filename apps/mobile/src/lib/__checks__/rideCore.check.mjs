// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/rideCore.check.mjs
import assert from 'node:assert/strict';

import { closeLabel, closeText, conflictIsBenign, conflictOutcome, modeSwitchGate, driverEndText, passengerEndText, distanceM, frameBounds, needsReframe, GENERIC_ERROR, originAfterGesture, pickupAfterRefocus, closesGesture, nextAnchor, NETWORK_ERROR, TIMEOUT_ERROR, parsePoint, rideErrorCode, rideErrorMessage, RideError, stoppedLongEnough, uuidv4, profileSaveMessage } from '../rideCore.ts';

// Errores de PostgREST: el texto del `raise exception` llega en message.
for (const code of ['fare_below_minimum', 'rate_limited', 'fare_raise_limit', 'phone_required', 'not_allowed', 'invalid_route', 'config_missing', 'driver_busy', 'documents_expired', 'offer_expired', 'already_rated', 'passenger_has_open_ride', 'invalid_passenger_count', 'vehicle_kind_mismatch', 'rating_window_closed', 'too_many_shares']) {
  assert.equal(rideErrorCode({ message: code, code: 'P0001' }), code, code);
  assert.notEqual(rideErrorMessage({ message: code }), GENERIC_ERROR, code);
}
assert.equal(rideErrorCode({ message: 'not allowed', code: '42501' }), 'not allowed'); // get_ride_contact
assert.equal(rideErrorMessage({ message: 'Network request failed' }), NETWORK_ERROR);
assert.equal(rideErrorMessage({ message: 'AbortError: Aborted' }), TIMEOUT_ERROR); // el tope de 15 s no es "sin internet"
assert.notEqual(rideErrorMessage({ message: 'AbortError: Aborted' }), NETWORK_ERROR);
for (const code of ['active_ride', 'phone_locked', 'phone_locked_active_ride', 'driver_not_found', 'vehicle_not_found', 'no_vehicle', 'reason_required', 'sos_not_found']) {
  assert.equal(rideErrorCode({ message: code }), code, code);
  assert.notEqual(rideErrorMessage({ message: code }), GENERIC_ERROR, code);
}
assert.equal(rideErrorMessage({ message: 'boom' }), GENERIC_ERROR);
assert.equal(rideErrorMessage(null), GENERIC_ERROR);
assert.match(rideErrorMessage({ message: 'fare_below_minimum' }), /mínimo/);
const re = new RideError({ message: 'driver_busy' });
assert.equal(re.code, 'driver_busy');
assert.equal(rideErrorMessage(re), re.message);
assert.equal(rideErrorCode(re), 'driver_busy');

// Punto: GeoJSON y EWKB hex (SRID 4326, little endian) de (-63.18, -17.78).
assert.deepEqual(parsePoint({ type: 'Point', coordinates: [-63.18, -17.78] }), { lng: -63.18, lat: -17.78 });
const dv = new DataView(new ArrayBuffer(25));
dv.setUint8(0, 1);
dv.setUint32(1, 0x20000001, true);
dv.setUint32(5, 4326, true);
dv.setFloat64(9, -63.18, true);
dv.setFloat64(17, -17.78, true);
assert.deepEqual(parsePoint(Array.from(new Uint8Array(dv.buffer), (b) => b.toString(16).padStart(2, '0')).join('')), { lng: -63.18, lat: -17.78 });
assert.equal(parsePoint(null), null);
assert.equal(parsePoint('zz'), null);
assert.equal(parsePoint({ type: 'Polygon' }), null);

// Parada larga: el ancla solo se mueve si se avanza mas de 30 m.
const A = { lat: -17.78, lng: -63.18 };
// Gesto sobre el mapa: origen valido solo si el centro no se movio de verdad.
assert.equal(originAfterGesture(A, { lat: A.lat + 0.00005, lng: A.lng }), A);
assert.equal(originAfterGesture(A, { lat: A.lat + 0.001, lng: A.lng }), null);
assert.equal(originAfterGesture(null, A), null);
// Gesto cortado (foco, recarga, Centrar): sin centro final no se restaura el origen viejo, aunque haya uno anterior.
assert.equal(originAfterGesture(A, null), null);
// Origen A, arrastre a B y foco perdido: al volver el punto pasa a B (centro real), no queda A.
const B = { lat: A.lat + 0.01, lng: A.lng };
assert.equal(pickupAfterRefocus(true, A, B), B);
assert.equal(pickupAfterRefocus(true, B, B), null); // el DidChange ya lo actualizó
assert.equal(pickupAfterRefocus(true, null, B), B);
assert.equal(pickupAfterRefocus(false, A, B), null); // sin gesto cortado no se toca
assert.equal(pickupAfterRefocus(true, A, null), null);
// Fin del gesto: el primer DidChange lo cierra aunque no traiga userInteraction (easeTo de Centrar); sin gesto pendiente, solo el del usuario.
assert.equal(closesGesture(true, false), true);
assert.equal(closesGesture(false, true), true);
assert.equal(closesGesture(false, false), false);
assert.ok(Math.abs(distanceM(A, { lat: -17.78 + 0.0009, lng: -63.18 }) - 100) < 1);
let a = nextAnchor(null, A, 0);
a = nextAnchor(a, { lat: -17.78 + 0.0001, lng: -63.18 }, 100_000); // ~11 m: sigue detenido
assert.equal(a.at, 0);
assert.equal(stoppedLongEnough(a, 299_000, 300), false);
assert.equal(stoppedLongEnough(a, 300_000, 300), true);
a = nextAnchor(a, { lat: -17.78 + 0.0005, lng: -63.18 }, 310_000); // ~55 m: se movio
assert.equal(a.at, 310_000);
assert.equal(stoppedLongEnough(null, 1e9, 300), false);

assert.match(uuidv4(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.notEqual(uuidv4(), uuidv4());
// invalid_transition: solo se calla si el viaje quedó cerrado o como se pedía
assert.equal(conflictIsBenign('cancelled_driver'), true);
assert.equal(conflictIsBenign('expired'), true);
assert.equal(conflictIsBenign('in_progress'), false);
assert.equal(conflictIsBenign('in_progress', 'in_progress'), true);
assert.equal(conflictIsBenign('completed', 'driver_arrived'), false);
assert.equal(conflictIsBenign(undefined), false);
// Tras releer: otro viaje abierto = callar; otro cerrado o terminado = aviso de cancelación; en curso o lectura fallida = error
assert.equal(conflictOutcome({ id: 'b', status: 'assigned' }, 'a', 'driver_arrived'), 'silent');
assert.equal(conflictOutcome({ id: 'b', status: 'cancelled_passenger' }, 'a'), 'cancelled');
assert.equal(conflictOutcome({ id: 'b', status: 'completed' }, 'a'), 'cancelled');
assert.equal(conflictOutcome({ id: 'a', status: 'cancelled_passenger' }, 'a', 'driver_arrived'), 'cancelled');
assert.equal(conflictOutcome({ id: 'a', status: 'expired' }, 'a'), 'silent');
assert.equal(conflictOutcome({ id: 'a', status: 'in_progress' }, 'a', 'driver_arrived'), 'warn');
assert.equal(conflictOutcome({ id: 'a', status: 'in_progress' }, 'a', 'in_progress'), 'silent');
assert.equal(conflictOutcome({ id: 'a', status: 'expired' }, 'a', undefined, true), 'warn');
assert.equal(conflictOutcome(null, 'a'), 'warn');
assert.equal(conflictOutcome({ id: 'a', status: 'cancelled_driver', cancelReason: 'admin_closed' }, 'a', 'driver_arrived'), 'cancelled'); // el sindicato cerró el viaje mientras el conductor actuaba
assert.equal(conflictOutcome({ id: 'a', status: 'cancelled_driver', cancelReason: 'Cancelado por el conductor' }, 'a', 'cancelled_driver'), 'silent'); // su propia cancelación no avisa
// Cierres del sindicato y automáticos: textos fijos por código, nunca "El conductor canceló"
assert.equal(closeText('cancelled_driver', 'admin_closed'), 'El sindicato cerró este viaje.');
assert.equal(closeText('cancelled_driver', 'auto_closed'), 'El viaje se cerró porque nunca se finalizó.');
assert.equal(closeText('cancelled_driver', 'Cancelado por el conductor'), null);
assert.equal(closeText('cancelled_driver', 'toString'), null);
assert.equal(closeText('cancelled_driver', null), null);
assert.equal(closeLabel('cancelled_driver', 'admin_closed'), 'Cerrado por el sindicato');
assert.equal(closeLabel('cancelled_driver', 'auto_closed'), 'Cerrado sin finalizar');
assert.equal(closeLabel('cancelled_driver', undefined), null);
// Un cancel_reason reservado en otro estado no es un cierre
assert.equal(closeText('cancelled_passenger', 'admin_closed'), null);
assert.equal(closeText('completed', 'auto_closed'), null);
assert.equal(closeLabel('cancelled_passenger', 'admin_closed'), null);
assert.equal(closeLabel('completed', 'auto_closed'), null);
assert.equal(passengerEndText('expired', 'admin_closed'), 'Nadie aceptó tu viaje a tiempo.');
assert.equal(driverEndText('cancelled_passenger', 'admin_closed'), 'El pasajero canceló el viaje.');
assert.equal(passengerEndText('cancelled_driver', 'Cancelado por el conductor'), 'El conductor canceló el viaje.');
assert.equal(passengerEndText('cancelled_driver', null), 'El conductor canceló el viaje.');
assert.equal(passengerEndText('cancelled_driver', 'admin_closed'), 'El sindicato cerró este viaje.');
assert.equal(passengerEndText('cancelled_driver', 'auto_closed'), 'El viaje se cerró porque nunca se finalizó.');
assert.equal(passengerEndText('expired', null), 'Nadie aceptó tu viaje a tiempo.');
assert.equal(passengerEndText('completed', null), null);
assert.equal(driverEndText('cancelled_passenger', null), 'El pasajero canceló el viaje.');
assert.equal(driverEndText('cancelled_driver', 'admin_closed'), 'El sindicato cerró este viaje.');
assert.equal(driverEndText('cancelled_driver', 'auto_closed'), 'El viaje se cerró porque nunca se finalizó.');
assert.equal(driverEndText('cancelled_driver', 'Cancelado por el conductor'), null);
assert.equal(driverEndText('completed', null), null);
assert.equal(rideErrorCode({ message: 'offer_accepted' }), 'offer_accepted');
assert.match(rideErrorMessage({ message: 'offer_accepted' }), /aceptó tu oferta/);
for (const st of ['requested', 'assigned', 'driver_arrived', 'in_progress']) assert.equal(modeSwitchGate(st, false), 'open', st);
assert.equal(modeSwitchGate('in_progress', true), 'open'); // dato viejo con error de red: sigue abierto
assert.equal(modeSwitchGate('completed', false), 'free'); // pendiente de calificar no bloquea
assert.equal(modeSwitchGate(null, false), 'free');
assert.equal(modeSwitchGate(null, true), 'unknown'); // cargando o sin red: no se sabe
assert.match(profileSaveMessage({ message: 'not allowed', code: '42501' }), /sesión expiró/);
assert.match(profileSaveMessage({ message: 'invalid_phone', code: 'P0001' }), /celular válido/);
// Encuadre: dos puntos iguales o en vertical nunca dan un rectangulo sin ancho (zoom maximo: la app se queda sin memoria); uno amplio no cambia.
const at = { lat: -17.77, lng: -63.17 };
for (const other of [at, { lat: -17.7701, lng: -63.17 }, { lat: -17.77, lng: -63.1701 }]) {
  const [w, s, e, n] = frameBounds([at, other]);
  assert.ok(e - w > 0.0039 && e - w < 0.0041, `ancho ${e - w}`);
  assert.ok(w < at.lng && at.lng < e && s <= at.lat && at.lat <= n);
}
assert.deepEqual(frameBounds([at, { lat: -17.78, lng: -63.18 }]), [-63.18, -17.78, -63.17, -17.77]);
// Encuadre de recogida (cuadro de ~1 km): quieto mientras el conductor esta dentro; se rehace al salir o al hacer la mitad del camino.
const enc = { lat: -17.78, lng: -63.18 };
assert.equal(needsReframe(enc, enc, at), false);
assert.equal(needsReframe({ lat: -17.7803, lng: -63.18 }, enc, at), false); // 33 m fuera: tolerancia
assert.equal(needsReframe({ lat: -17.781, lng: -63.18 }, enc, at), true);
assert.equal(needsReframe({ lat: -17.777, lng: -63.177 }, enc, at), false);
assert.equal(needsReframe({ lat: -17.774, lng: -63.174 }, enc, at), true);
assert.equal(needsReframe(at, at, at), false); // ya en la recogida
console.log('rideCore.check OK');
