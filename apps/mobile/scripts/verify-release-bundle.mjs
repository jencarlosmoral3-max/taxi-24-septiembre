// Verifica el bundle JS de un build release (index.android.bundle, Hermes o texto).
// Uso: node scripts/verify-release-bundle.mjs <bundle> <EXPO_PUBLIC_SUPABASE_URL>
// Falla (exit 1) si apunta a un Supabase local, filtra una clave de servicio o incluye la pantalla dev-components.
import { readFileSync } from 'node:fs';

const [file, url] = process.argv.slice(2);
if (!file || !url) {
  console.error('uso: verify-release-bundle.mjs <bundle> <supabase-url>');
  process.exit(2);
}
const text = readFileSync(file).toString('latin1'); // los strings ASCII de Hermes quedan legibles
const fails = [];

const host = new URL(url).host;
if (new URL(url).protocol !== 'https:' || /^(localhost|127\.|10\.|192\.168\.)/.test(host)) fails.push(`la URL de Supabase no es remota https: ${host}`);
if (!text.includes(host)) fails.push(`el bundle no contiene la URL remota ${host}`);
if (/(127\.0\.0\.1|localhost|10\.0\.2\.2):54321/.test(text)) fails.push('el bundle apunta al Supabase local (:54321)');
if (text.includes('service_role')) fails.push('el bundle contiene "service_role"');
if (/sb_secret_[A-Za-z0-9_-]{20,}/.test(text)) fails.push('el bundle contiene una clave sb_secret_');
if (text.includes('./dev-components')) fails.push('la ruta dev-components entró en el bundle');
for (const m of text.matchAll(/eyJ[\w-]{8,}\.(eyJ[\w-]{8,})\.[\w-]{8,}/g)) {
  try {
    const role = JSON.parse(Buffer.from(m[1], 'base64url').toString()).role;
    if (role && role !== 'anon') fails.push(`JWT embebido con role=${role}`);
  } catch {
    /* no era un JWT */
  }
}

if (fails.length) {
  console.error('FALLA verificación del bundle:\n- ' + fails.join('\n- '));
  process.exit(1);
}
console.log(`bundle OK (${(text.length / 1e6).toFixed(1)} MB, ${host})`);
