// Ejecutar (desde apps/mobile): node --experimental-strip-types src/lib/__checks__/sentryScrub.check.mjs
import assert from 'node:assert/strict';

import { scrubBreadcrumb, scrubEvent, scrubString } from '../sentryScrub.ts';

const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const uuid = '550e8400-e29b-41d4-a716-446655440000';
const clean = (s) => scrubString(s);

// Textos con datos personales
assert.equal(clean('llamar a +591 71234567 ya'), 'llamar a [phone] ya');
assert.equal(clean('tel 71234567'), 'tel [phone]');
assert.equal(clean('mail juan.perez@gmail.com falló'), 'mail [email] falló');
assert.equal(clean(`token ${jwt}`), 'token [token]');
assert.equal(clean('Authorization: Bearer abc123xyz'), 'Authorization: Bearer [token]');
assert.equal(clean('ExponentPushToken[AbCdEf123_x-y] listo'), '[token] listo');
assert.equal(clean('FCM ' + 'a1b2c3d4e5:APA91b' + 'x'.repeat(60)), 'FCM [token]');
assert.equal(clean('en -17.783327, -63.182140 hoy'), 'en [coords] hoy');
assert.equal(clean('lat -17.78332 solo'), 'lat [coord] solo');
assert.equal(clean('vyro://viaje/en-vivo?x=1#t=abcDEF123_-9'), 'vyro://viaje/en-vivo?[query]#t=[token]');
assert.equal(clean('https://x.web.app/v/abc#t=SECRETO'), 'https://x.web.app/v/abc#t=[token]');
assert.equal(clean('GET https://p.supabase.co/rest/v1/profiles?phone=eq.%2B59171234567&select=*'), 'GET https://p.supabase.co/rest/v1/profiles?[query]');
assert.equal(clean('pin=1234 mal'), 'pin=[redacted] mal');
assert.equal(clean('PIN: 4821'), 'pin=[redacted]');
// Texto libre con JSON, PIN, tokens, teléfonos codificados, ids con teléfono, coordenadas cortas y claves de dirección
assert.equal(clean('{"pin":"4821","full_name":"Ana Perez"}'), '{"pin":"[redacted]","full_name":"[redacted]"}');
assert.equal(clean('PIN 4821 incorrecto'), 'pin=[redacted] incorrecto');
assert.equal(clean('pin incorrecto: 4821'), 'pin=[redacted]');
assert.equal(clean('{"refresh_token":"abc123DEF456"}'), '{"refresh_token":"[redacted]"}');
assert.equal(clean('refresh_token=abc123DEF456 expiró'), 'refresh_token=[redacted] expiró');
assert.equal(clean('{"origin_text":"Av. Banzer 123","p_dest_text":"Plaza","status":"ok"}'), '{"origin_text":"[redacted]","p_dest_text":"[redacted]","status":"ok"}');
assert.equal(clean('filtro %2B59171234567 falló'), 'filtro [phone] falló');
assert.equal(clean('canal user_71234567 caído'), 'canal user_[phone] caído');
assert.equal(clean('en -17.783, -63.182 hoy'), 'en [coords] hoy');
assert.equal(clean('en -17.78, -63.18 hoy'), 'en [coords] hoy');
assert.equal(clean('lat=-17.8 lng: -63.2'), 'lat=[coord] lng: [coord]');
assert.equal(clean('punto -17.783 solo'), 'punto [coord] solo');
// No rompe lo que no es personal
assert.equal(clean('PGRST116 y 23505: duplicate key'), 'PGRST116 y 23505: duplicate key');
assert.equal(clean('ERR_NETWORK_FAILED HTTP 500 en 1.234 s'), 'ERR_NETWORK_FAILED HTTP 500 en 1.234 s');
assert.equal(clean('Vyro 1.0.0 (1042) expo 58.0.1'), 'Vyro 1.0.0 (1042) expo 58.0.1');
assert.equal(clean('tardó 350 ms, reintento 2 de 3, timeout 30s'), 'tardó 350 ms, reintento 2 de 3, timeout 30s');
assert.equal(clean('{"status":"ok","code":"23505","retries":3}'), '{"status":"ok","code":"23505","retries":3}');
assert.equal(clean('pin de 3 dígitos requerido'), 'pin de 3 dígitos requerido');
assert.equal(clean(`viaje ${uuid} en curso`), `viaje ${uuid} en curso`);
assert.equal(clean('TypeError: undefined is not a function'), 'TypeError: undefined is not a function');
assert.equal(clean('app:///index.android.bundle:1:2345'), 'app:///index.android.bundle:1:2345');
assert.equal(clean('versión 1.0.0 (1042)'), 'versión 1.0.0 (1042)');

// Evento completo
const ev = scrubEvent({
  message: 'fallo para ana@x.com',
  sdk: { name: 'sentry.javascript.react-native', version: '8.28.1' },
  release: 'bo.vyro.app@1.0.0+1042',
  dist: '1042',
  environment: 'production',
  user: { id: 'u1', email: 'ana@x.com', ip_address: '1.2.3.4' },
  server_name: 'Pixel de Ana',
  extra: { ride: { pickup: 'Av. Banzer 123' } },
  request: { method: 'POST', url: 'https://p.supabase.co/rest/v1/rides?select=*', data: { phone: '71234567', pin: '1234' }, headers: { Authorization: 'Bearer x' }, cookies: { a: 'b' } },
  contexts: { device: { name: 'Celular de Ana', model: 'SM-J700M' }, os: { name: 'Android', version: '8' } },
  tags: { phone: '71234567', screen: 'perfil' },
  exception: { values: [{ type: 'Error', value: 'rpc falló: +59171234567', stacktrace: { frames: [{ filename: 'app:///index.android.bundle', function: 'f', lineno: 1, colno: 2, vars: { nombre: 'Ana' } }] } }] },
});
assert.equal(ev.user, undefined);
assert.equal(ev.release, 'bo.vyro.app@1.0.0+1042');
assert.equal(ev.dist, '1042');
assert.equal(ev.environment, 'production');
assert.equal(ev.sdk.name, 'sentry.javascript.react-native');
assert.equal(ev.server_name, undefined);
assert.equal(ev.extra, undefined);
assert.equal(ev.message, 'fallo para [email]');
assert.deepEqual(ev.request, { method: 'POST', url: 'https://p.supabase.co/rest/v1/rides?[query]' });
assert.equal(ev.contexts.device.name, '[redacted]');
assert.equal(ev.contexts.device.model, 'SM-J700M');
assert.equal(ev.contexts.os.name, 'Android'); // nombre del SO se conserva; el de la persona/dispositivo no
assert.equal(ev.contexts.os.version, '8');
assert.equal(ev.tags.phone, '[redacted]');
assert.equal(ev.tags.screen, 'perfil');
const fr = ev.exception.values[0].stacktrace.frames[0];
assert.equal(fr.vars, undefined);
assert.equal(fr.filename, 'app:///index.android.bundle');
assert.equal(fr.lineno, 1);
assert.equal(ev.exception.values[0].value, 'rpc falló: [phone]');
assert.ok(!JSON.stringify(ev).match(/Ana|71234567|1\.2\.3\.4|Banzer|Bearer x/));

// Breadcrumbs
assert.equal(scrubBreadcrumb({ category: 'console', message: 'Hola Ana' }), null);
assert.equal(scrubBreadcrumb({ category: 'ui.click', message: 'Pressable Ana' }), null);
const http = scrubBreadcrumb({ type: 'http', category: 'fetch', data: { url: 'https://p.supabase.co/rest/v1/profiles?phone=eq.71234567', method: 'POST', status_code: 200, request_body: '{"phone":"71234567"}', headers: { a: 'b' } } });
assert.deepEqual(http.data, { url: 'https://p.supabase.co/rest/v1/profiles?[query]', method: 'POST', status_code: 200 });
const nav = scrubBreadcrumb({ category: 'navigation', data: { from: '/destino', to: '/viaje/tarifa' } });
assert.deepEqual(nav.data, { from: '/destino', to: '/viaje/tarifa' });
assert.equal(scrubBreadcrumb({ category: 'app.lifecycle', message: 'x@y.com' }).message, '[email]');

// Profundidad: no explota con objetos circulares ni muy hondos
const deep = {}; let cur = deep; for (let i = 0; i < 30; i++) { cur.a = {}; cur = cur.a; }
assert.doesNotThrow(() => scrubEvent({ extra2: deep }));
// Rendimiento: 80 KB patológicos deben limpiarse sin explotar (el tope de 4 KB acota el costo). Límite holgado: el reloj de CI varía.
for (const big of ['a@'.repeat(40000), 'a.'.repeat(40000), '1 '.repeat(40000), 'x'.repeat(80000), '"a":"'.repeat(15000), 'pin '.repeat(20000)]) {
  const t0 = performance.now();
  scrubString(big);
  const ms = performance.now() - t0;
  assert.ok(ms < 1000, `scrubString tardó ${ms.toFixed(1)} ms`);
}
assert.equal(clean('rpc ' + 'z'.repeat(5000)).endsWith('[truncado]') || clean('rpc ' + 'z'.repeat(5000)).length < 4200, true);
assert.equal(clean('smtp://u@h.com/x?pw=1'), 'smtp://[email]/x?[query]');
assert.equal(clean('lat -17.7833 solo'), 'lat [coord] solo');
console.log('sentryScrub.check OK');
