// Verifica el bundle JS de un build release.
// Uso: node scripts/verify-release-bundle.mjs <bundle> <EXPO_PUBLIC_SUPABASE_URL> [--host-only]
//  - Sin flag: bundle en JS PLANO (`expo export --no-bytecode`, mismas variables que el build). Comprueba host remoto, sin
//    Supabase local, sin claves de servicio, sin dev-components. Los literales se exigen entre comillas: así el código de
//    librerías (`startsWith("sb_secret_")`) no da falsos positivos.
//  - --host-only: para el .hbc de Hermes, que une strings y no permite buscar literales con fiabilidad: solo host presente y
//    sin Supabase local.
import { readFileSync } from 'node:fs';

const [file, url, mode] = process.argv.slice(2);
if (!file || !url) {
  console.error('uso: verify-release-bundle.mjs <bundle> <supabase-url> [--host-only]');
  process.exit(2);
}
const hostOnly = mode === '--host-only';
const text = readFileSync(file).toString('latin1');
const fails = [];

const u = new URL(url);
if (u.protocol !== 'https:' || /^(localhost|127\.|10\.|192\.168\.)/.test(u.host)) fails.push(`la URL de Supabase no es remota https: ${u.host}`);
if (!text.includes(u.host)) fails.push(`el bundle no contiene la URL remota ${u.host}`);
if (/(127\.0\.0\.1|localhost|10\.0\.2\.2):54321/.test(text)) fails.push('el bundle apunta al Supabase local (:54321)');

if (!hostOnly) {
  const Q = '["\'`]';
  if (new RegExp(`${Q}service_role${Q}`).test(text)) fails.push('el bundle contiene el literal "service_role"');
  if (new RegExp(`${Q}sb_secret_[A-Za-z0-9_-]{20,}${Q}`).test(text)) fails.push('el bundle contiene una clave sb_secret_');
  if (text.includes('./dev-components')) fails.push('la ruta dev-components entró en el bundle');
  for (const m of text.matchAll(new RegExp(`${Q}eyJ[\\w-]{8,}\\.(eyJ[\\w-]{8,})\\.[\\w-]{8,}${Q}`, 'g'))) {
    try {
      const role = JSON.parse(Buffer.from(m[1], 'base64url').toString()).role;
      if (role && role !== 'anon') fails.push(`JWT embebido con role=${role}`);
    } catch {
      /* no era un JWT */
    }
  }
}

if (fails.length) {
  console.error('FALLA verificación del bundle:\n- ' + fails.join('\n- '));
  process.exit(1);
}
console.log(`bundle OK${hostOnly ? ' (solo host)' : ''} (${(text.length / 1e6).toFixed(1)} MB, ${u.host})`);
