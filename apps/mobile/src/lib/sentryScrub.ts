// Limpieza de datos personales antes de enviar nada a Sentry. Función pura (sin imports): se prueba con
// src/lib/__checks__/sentryScrub.check.mjs. Lo que no se puede reconocer por patrón (nombres, direcciones en
// texto libre) se elimina por la CLAVE donde viaja o se descarta el breadcrumb entero.

const REDACTED = '[redacted]';

// Claves cuyo valor nunca sale. Exactas (normalizadas: minúsculas, sin _ ni -) o que CONTIENEN un fragmento.
const EXACT_KEYS = new Set(['name', 'fullname', 'firstname', 'lastname', 'username', 'displayname', 'devicename', 'servername', 'nombre', 'apellido', 'pin', 'otp', 'lat', 'lng', 'lon', 'tel', 'body', 'cookie', 'cookies', 'jwt', 'jti']);
const KEY_FRAGMENTS = ['email', 'correo', 'phone', 'telefono', 'celular', 'whatsapp', 'address', 'direccion', 'token', 'password', 'secret', 'authorization', 'apikey', 'anonkey', 'latitude', 'longitude', 'coord', 'pickup', 'dropoff', 'destination', 'destino', 'origen', 'ubicacion', 'location', 'fragment', 'origin', 'dest'];
const isSensitiveKey = (key: string) => {
  const k = key.toLowerCase().replace(/[_-]/g, '');
  return EXACT_KEYS.has(k) || KEY_FRAGMENTS.some((f) => k.includes(f));
};
const redactJsonPair = (m: string, key: string) => (isSensitiveKey(key) ? `"${key}":"${REDACTED}"` : m);

// Texto libre: patrones reconocibles.
const PATTERNS: [RegExp, string | ((m: string, key: string) => string)][] = [
  [/([a-z][\w+.-]*:\/\/[^\s?#"']+)\?[^\s#"']*/gi, '$1?[query]'], // consultas de URL (filtros con teléfono, coordenadas, tokens)
  [/#t=[^\s&"']*/gi, '#t=[token]'], // fragmento del viaje en vivo
  [/#[^\s"']*(access_token|refresh_token|token)=[^\s"']*/gi, '#[token]'], // retorno de OAuth
  [/[\w.+-]{1,64}@[\w-]{1,63}(\.[\w-]{1,63})*\.[A-Za-z]{2,24}/g, '[email]'],
  [/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, '[token]'], // JWT (sesión de Supabase)
  [/ExponentPushToken\[[^\]]*\]/g, '[token]'],
  [/\bbearer\s+\S+/gi, 'Bearer [token]'],
  [/"([\w-]{1,40})"\s*:\s*(?:"(?:[^"\\]|\\.){0,300}"|[^,}\s"]{1,300})/g, redactJsonPair], // JSON dentro de texto: se decide por la clave
  [/\b(access_token|refresh_token|id_token|token|apikey|api_key|password|secret)\s*[:=]\s*["']?[^\s&"',;}]+/gi, '$1=[redacted]'], // clave=valor fuera de URL
  [/\bpin\b\s*[:=]\s*\S+/gi, 'pin=[redacted]'],
  [/\bpin\b[^\d\n]{0,25}\d{3,8}\b/gi, 'pin=[redacted]'], // "PIN 4821 incorrecto", "pin incorrecto: 4821"
  [/\b(lat|lng|lon|latitude|longitude)\b(\s*[:=]\s*)-?\d{1,3}(?:\.\d+)?/gi, '$1$2[coord]'],
  // shortcut: un par "a.bc, d.ef" cualquiera se toma por coordenada (borra de más, nunca de menos); si molesta, exigir signo o 3 decimales.
  [/(?<![\w.-])-?\d{1,3}\.\d{2,}\s*[,;]\s*-?\d{1,3}\.\d{2,}(?![\w-])/g, '[coords]'], // par lat,lng
  [/(?<![\w.-])-?\d{1,3}\.\d{4,}(?![\w-])/g, '[coord]'], // coordenada suelta
  [/(?<![\w.-])-\d{1,3}\.\d{3}(?![\w-])/g, '[coord]'], // negativa con 3 decimales (Bolivia: lat y lng son negativas)
  [/%2B\d{6,}/gi, '[phone]'], // +591... codificado en URL
  [/(?<=[A-Za-z]_)\d{8,}(?!\d)/g, '[phone]'], // user_71234567
  [/(?<![\w-])\+?\d[\d\s-]{5,}\d(?![\w-])/g, '[phone]'], // teléfonos (no toca UUID: sus tramos van pegados a - y letras)
  [/(?<![\w.-])[A-Za-z0-9_:-]{40,}(?![\w.-])/g, '[token]'], // claves largas (token FCM, anon key, etc.)
];

// Tope antes de los patrones: acota el costo de las regex sobre textos enormes (un mensaje de error de 80 KB).
const MAX_STRING = 4096;
export function scrubString(s: string): string {
  return PATTERNS.reduce((acc, [re, to]) => (typeof to === 'string' ? acc.replace(re, to) : acc.replace(re, to)), s.length > MAX_STRING ? s.slice(0, MAX_STRING) + '[truncado]' : s);
}

const MAX_DEPTH = 8;
function scrubValue(v: unknown, depth: number): unknown {
  if (typeof v === 'string') return scrubString(v);
  if (v === null || typeof v !== 'object') return v;
  if (depth >= MAX_DEPTH) return REDACTED;
  if (Array.isArray(v)) return v.map((x) => scrubValue(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = isSensitiveKey(k) ? REDACTED : scrubValue(val, depth + 1);
  return out;
}

type Plain = Record<string, unknown>;

// Evento: se limpia todo, se borra el usuario, la IP, el cuerpo/cabeceras/consulta de la petición y las variables de los frames.
export function scrubEvent<T>(event: T): T {
  const e = scrubValue(event, 0) as Plain;
  delete e.user;
  delete e.server_name;
  delete e.extra;
  // `name` suelto se redacta siempre (puede ser una persona), salvo el nombre del SDK y del SO/runtime/app, que no son personales.
  const o = event as Plain;
  if (o.sdk) e.sdk = o.sdk;
  // release (`bo.vyro.app@1.0.0+1042`), dist y environment no son personales y el patrón de correo los confunde.
  for (const k of ['release', 'dist', 'environment']) if (typeof o[k] === 'string') e[k] = o[k];
  const octx = o.contexts as Record<string, Plain> | undefined;
  const ectx = e.contexts as Record<string, Plain> | undefined;
  for (const c of ['os', 'runtime', 'app']) if (octx?.[c] && ectx?.[c] && typeof octx[c].name === 'string') ectx[c].name = octx[c].name;
  const req = (event as Plain).request as Plain | undefined;
  if (req) e.request = { ...(typeof req.method === 'string' ? { method: req.method } : {}), ...(typeof req.url === 'string' ? { url: scrubString(req.url) } : {}) };
  const ex = (e.exception as Plain | undefined)?.values;
  if (Array.isArray(ex)) for (const v of ex as Plain[]) for (const f of ((v.stacktrace as Plain | undefined)?.frames as Plain[] | undefined) ?? []) delete f.vars;
  return e as T;
}

// Categorías que arrastran texto de la interfaz o de consola (pueden traer nombres o direcciones): se descartan.
const DROP_CATEGORIES = /^(console|ui\.(click|tap|input|scroll|swipe)|touch)/;

export function scrubBreadcrumb<T>(crumb: T): T | null {
  const b = crumb as Plain;
  const category = typeof b.category === 'string' ? b.category : '';
  if (DROP_CATEGORIES.test(category)) return null;
  const data = b.data as Plain | undefined;
  if (b.type === 'http' || category === 'fetch' || category === 'xhr') {
    // solo método, estado y URL sin consulta: nunca cuerpos ni cabeceras
    const keep: Plain = {};
    if (data) {
      for (const k of ['method', 'status_code', 'url']) if (data[k] !== undefined) keep[k] = typeof data[k] === 'string' ? scrubString(data[k] as string) : data[k];
    }
    return { ...b, message: undefined, data: keep } as T;
  }
  return scrubValue(b, 0) as T;
}
